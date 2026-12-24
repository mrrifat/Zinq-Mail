/**
 * Shows dates and times the way the person chose in Settings > Account.
 *
 * "Automatic" (what every account starts with) follows this device: its time
 * zone, and dates written the way its language does. The choice is kept in
 * localStorage as well, so a page opens right before the settings are loaded.
 */
import { useEffect, useSyncExternalStore } from "react";
import { isValidTimezone, utcToWall, wallToUtc } from "./calendar/timezones";

export type DateFormat = "auto" | "ISO" | "MM/DD/YYYY" | "DD/MM/YYYY";
interface Choice {
  /** "" follows the device. */
  timeZone: string;
  dateFormat: DateFormat;
}

const KEY = "zinq_date_display";
const AUTO: Choice = { timeZone: "", dateFormat: "auto" };
const listeners = new Set<() => void>();
let current: Choice | null = null;

/** "UTC" is what accounts held before anyone chose a zone, so it means automatic; chosen UTC is "Etc/UTC". */
export function isAutomaticZone(tz: string | undefined): boolean {
  return !tz || tz === "UTC";
}

function clean(raw: { timezone?: unknown; dateFormat?: unknown }): Choice {
  const tz = typeof raw.timezone === "string" ? raw.timezone : "";
  const format = raw.dateFormat;
  return {
    timeZone: isAutomaticZone(tz) || !isValidTimezone(tz) ? "" : tz,
    dateFormat: format === "ISO" || format === "MM/DD/YYYY" || format === "DD/MM/YYYY" ? format : "auto",
  };
}

function choice(): Choice {
  if (typeof window === "undefined") return current || AUTO;
  if (!current) {
    try {
      current = clean(JSON.parse(localStorage.getItem(KEY) || "{}"));
    } catch {
      current = AUTO;
    }
  }
  return current;
}

/** Call with the account's settings whenever they are loaded or saved. */
export function applyDateDisplay(prefs: { timezone?: string; dateFormat?: string }) {
  const next = clean(prefs);
  const before = choice();
  if (next.timeZone === before.timeZone && next.dateFormat === before.dateFormat) return;
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ timezone: next.timeZone, dateFormat: next.dateFormat }));
  } catch {
    /* storage blocked: the choice still holds on this page */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Redraws the component when the choice changes. With `load`, also gets the account's settings. */
export function useDateDisplay(load = false): Choice {
  const value = useSyncExternalStore(subscribe, choice, () => AUTO);
  useEffect(() => {
    if (!load) return;
    fetch("/api/settings/preferences")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.preferences && applyDateDisplay(d.preferences))
      .catch(() => {});
  }, [load]);
  return value;
}

/** The zone times are shown in. */
export function shownTimeZone(): string {
  return choice().timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/**
 * A Date whose own clock (getHours, getDate...) reads as the chosen zone's.
 * For laying out days and hours; turn it back with fromShown before saving.
 */
export function toShown(d: Date): Date {
  const { timeZone } = choice();
  if (!timeZone || Number.isNaN(d.getTime())) return new Date(d);
  const w = new Date(utcToWall(d.getTime(), timeZone));
  return new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds(), w.getUTCMilliseconds());
}

/** The real moment behind a Date made by toShown. */
export function fromShown(d: Date): Date {
  const { timeZone } = choice();
  if (!timeZone || Number.isNaN(d.getTime())) return new Date(d);
  return new Date(wallToUtc(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()), timeZone));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The value for <input type="datetime-local">, in the chosen zone. */
export function toInputValue(d: Date): string {
  const s = toShown(d);
  return `${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}T${pad(s.getHours())}:${pad(s.getMinutes())}`;
}

/** The moment typed into <input type="datetime-local">, in the chosen zone. Invalid Date when empty. */
export function fromInputValue(value: string): Date {
  const { timeZone } = choice();
  if (!timeZone) return new Date(value);
  const wall = Date.parse(`${value}Z`);
  return Number.isNaN(wall) ? new Date(NaN) : new Date(wallToUtc(wall, timeZone));
}

type Locale = string | undefined;
export interface DayOptions {
  weekday?: "short" | "long";
  day?: "numeric";
  month?: "short" | "long" | "numeric";
  year?: "numeric";
}

/** Shows a Date made by toShown, or a plain calendar day. */
export function showWallDay(d: Date, options: DayOptions, locale?: Locale): string {
  const { dateFormat } = choice();
  if (dateFormat === "auto") return d.toLocaleDateString(locale, options);
  const [y, m, day] = [String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate())];
  const text = dateFormat === "ISO" ? `${y}-${m}-${day}` : dateFormat === "MM/DD/YYYY" ? `${m}/${day}/${y}` : `${day}/${m}/${y}`;
  return options.weekday ? `${d.toLocaleDateString(locale, { weekday: options.weekday })} ${text}` : text;
}

/** Day and time of a Date made by toShown. */
export function showWallDayTime(d: Date, day: DayOptions, time: Intl.DateTimeFormatOptions, locale?: Locale): string {
  if (choice().dateFormat === "auto") return d.toLocaleString(locale, { ...day, ...time });
  return `${showWallDay(d, day, locale)}, ${d.toLocaleTimeString(locale, time)}`;
}

const SHORT_DAY: DayOptions = { day: "numeric", month: "short", year: "numeric" };
const NUMBERS: DayOptions = { day: "numeric", month: "numeric", year: "numeric" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

/** A moment as a day, "24 Dec 2026" or in the chosen format. */
export function showDay(d: Date, options: DayOptions = SHORT_DAY, locale?: Locale): string {
  return showWallDay(toShown(d), options, locale);
}

/** A moment as a numbers-only day, "24/12/2026". */
export function showNumericDay(d: Date): string {
  return showDay(d, NUMBERS);
}

/** A moment as a clock time. */
export function showTime(d: Date, options: Intl.DateTimeFormatOptions = CLOCK, locale?: Locale): string {
  return d.toLocaleTimeString(locale, { ...options, timeZone: choice().timeZone || undefined });
}

/** A moment as day and time. */
export function showDayTime(d: Date, day: DayOptions = SHORT_DAY, time: Intl.DateTimeFormatOptions = CLOCK, locale?: Locale): string {
  const { timeZone, dateFormat } = choice();
  if (dateFormat === "auto") return d.toLocaleString(locale, { ...day, ...time, timeZone: timeZone || undefined });
  return `${showDay(d, day, locale)}, ${showTime(d, time, locale)}`;
}
