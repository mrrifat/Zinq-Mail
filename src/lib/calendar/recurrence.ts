/**
 * Repeating events: reads a repeat rule (RFC 5545 RRULE) and lists the times
 * an event happens. No server-only imports: the calendar page uses this too.
 */
import { utcToWall, wallToUtc } from "./timezones";

const DAY = 86_400_000;
export const ICS_DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const FREQS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
type Freq = (typeof FREQS)[number];

export interface RepeatRule {
  freq: Freq;
  interval: number;
  count: number | null;
  /** The UNTIL value as written: 20261231 or 20261231T235959Z. */
  until: string;
  byDay: Array<{ n: number; day: number }>;
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  weekStart: number;
}

const numbers = (v: string | undefined, min: number, max: number) =>
  (v || "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n !== 0 && n >= min && n <= max);

/** Null when the text isn't a rule we can follow (hourly rules, week numbers). */
export function parseRule(text: string): RepeatRule | null {
  const parts: Record<string, string> = {};
  for (const p of text.trim().replace(/^RRULE:/i, "").split(";")) {
    const i = p.indexOf("=");
    if (i > 0) parts[p.slice(0, i).trim().toUpperCase()] = p.slice(i + 1).trim().toUpperCase();
  }
  if (!FREQS.includes(parts.FREQ as Freq)) return null;
  if (["BYWEEKNO", "BYYEARDAY", "BYHOUR", "BYMINUTE", "BYSECOND"].some((k) => parts[k]?.includes(","))) return null;
  if (parts.BYWEEKNO || parts.BYYEARDAY) return null;
  if (parts.UNTIL && !/^\d{8}(T\d{6}Z?)?$/.test(parts.UNTIL)) return null;
  const byDay = (parts.BYDAY || "")
    .split(",")
    .map((d) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ n: Number(m[1] || 0), day: ICS_DAYS.indexOf(m[2] as (typeof ICS_DAYS)[number]) }));
  const count = Number(parts.COUNT);
  return {
    freq: parts.FREQ as Freq,
    interval: Math.max(1, Math.floor(Number(parts.INTERVAL)) || 1),
    count: Number.isInteger(count) && count > 0 ? count : null,
    until: parts.UNTIL || "",
    byDay,
    byMonthDay: numbers(parts.BYMONTHDAY, -31, 31),
    byMonth: numbers(parts.BYMONTH, 1, 12),
    bySetPos: numbers(parts.BYSETPOS, -366, 366),
    weekStart: Math.max(0, parts.WKST ? ICS_DAYS.indexOf(parts.WKST as (typeof ICS_DAYS)[number]) : 1),
  };
}

export function formatRule(r: RepeatRule): string {
  return [
    `FREQ=${r.freq}`,
    r.interval > 1 ? `INTERVAL=${r.interval}` : "",
    r.count ? `COUNT=${r.count}` : r.until ? `UNTIL=${r.until}` : "",
    r.byMonth.length ? `BYMONTH=${r.byMonth.join(",")}` : "",
    r.byMonthDay.length ? `BYMONTHDAY=${r.byMonthDay.join(",")}` : "",
    r.byDay.length ? `BYDAY=${r.byDay.map((d) => `${d.n || ""}${ICS_DAYS[d.day]}`).join(",")}` : "",
    r.bySetPos.length ? `BYSETPOS=${r.bySetPos.join(",")}` : "",
    r.weekStart !== 1 ? `WKST=${ICS_DAYS[r.weekStart]}` : "",
  ]
    .filter(Boolean)
    .join(";");
}

/** The last wall time a rule allows. */
export function untilWall(until: string, tz: string): number {
  if (!until) return Infinity;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(until);
  if (!m) return Infinity;
  if (!m[4]) return Date.UTC(+m[1], +m[2] - 1, +m[3], 23, 59, 59);
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return m[7] ? utcToWall(at, tz) : at;
}

const dow = (day: number) => new Date(day).getUTCDay();

/** Days (UTC midnights) in a month that match the rule. */
function monthDays(r: RepeatRule, year: number, month: number, startDay: number): number[] {
  const len = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const at = (d: number) => Date.UTC(year, month, d);
  if (!r.byDay.length && !r.byMonthDay.length) return startDay <= len ? [at(startDay)] : [];
  let days = Array.from({ length: len }, (_, i) => i + 1);
  if (r.byMonthDay.length) {
    const wanted = new Set(r.byMonthDay.map((d) => (d > 0 ? d : len + 1 + d)));
    days = days.filter((d) => wanted.has(d));
  }
  if (r.byDay.length) {
    days = days.filter((d) =>
      r.byDay.some((b) => {
        if (dow(at(d)) !== b.day) return false;
        if (!b.n) return true;
        return b.n > 0 ? Math.ceil(d / 7) === b.n : Math.ceil((len + 1 - d) / 7) === -b.n;
      })
    );
  }
  return days.map(at);
}

/** Days that match the rule in its step-th period (day, week, month or year). */
function periodDays(r: RepeatRule, firstDay: number, step: number): { from: number; days: number[] } {
  const n = step * r.interval;
  const first = new Date(firstDay);
  let from: number;
  let days: number[];
  if (r.freq === "DAILY") {
    from = firstDay + n * DAY;
    days = [from].filter((d) => {
      const date = new Date(d);
      const len = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      if (r.byDay.length && !r.byDay.some((b) => b.day === date.getUTCDay())) return false;
      return !r.byMonthDay.length || r.byMonthDay.some((m) => (m > 0 ? m : len + 1 + m) === date.getUTCDate());
    });
  } else if (r.freq === "WEEKLY") {
    from = firstDay - ((dow(firstDay) - r.weekStart + 7) % 7) * DAY + n * 7 * DAY;
    const wanted = r.byDay.length ? r.byDay.map((b) => b.day) : [dow(firstDay)];
    days = Array.from({ length: 7 }, (_, i) => from + i * DAY).filter((d) => wanted.includes(dow(d)));
  } else if (r.freq === "MONTHLY") {
    from = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1);
    const d = new Date(from);
    days = monthDays(r, d.getUTCFullYear(), d.getUTCMonth(), first.getUTCDate());
  } else {
    const year = first.getUTCFullYear() + n;
    from = Date.UTC(year, 0, 1);
    const wholeYear = !r.byMonth.length && (r.byDay.length || r.byMonthDay.length);
    if (wholeYear && r.byDay.some((b) => b.n)) {
      // "The 20th Monday of the year": counted over the whole year, not per month.
      const all = Array.from({ length: Math.round((Date.UTC(year + 1, 0, 1) - from) / DAY) }, (_, i) => from + i * DAY);
      days = all.filter((d) =>
        r.byDay.some((b) => {
          if (dow(d) !== b.day) return false;
          const same = all.filter((x) => dow(x) === b.day);
          return !b.n || same[b.n > 0 ? b.n - 1 : same.length + b.n] === d;
        })
      );
    } else {
      const months = r.byMonth.length ? r.byMonth.map((m) => m - 1) : wholeYear ? Array.from({ length: 12 }, (_, i) => i) : [first.getUTCMonth()];
      days = months.flatMap((m) => monthDays(r, year, m, first.getUTCDate()));
    }
  }
  if (r.byMonth.length) days = days.filter((d) => r.byMonth.includes(new Date(d).getUTCMonth() + 1));
  days = [...new Set(days)].sort((a, b) => a - b);
  if (r.bySetPos.length) {
    const picked = r.bySetPos.map((p) => days[p > 0 ? p - 1 : days.length + p]);
    days = days.filter((d) => picked.includes(d));
  }
  return { from, days };
}

/**
 * Wall times a repeating event starts at, between two wall times. The event's
 * own start is always the first one.
 */
export function ruleStarts(ruleText: string, startWall: number, fromWall: number, toWall: number, tz = "UTC"): number[] {
  const first = startWall >= fromWall && startWall <= toWall ? [startWall] : [];
  const r = parseRule(ruleText);
  if (!r) return first;
  const until = untilWall(r.until, tz);
  const firstDay = Math.floor(startWall / DAY) * DAY;
  const time = startWall - firstDay;
  const out = first;
  let made = 1;
  let step = 0;
  if (!r.count && fromWall > startWall) {
    // Nothing to count, so skip straight to the period before the wanted range.
    const days = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[r.freq] * r.interval;
    step = Math.max(0, Math.floor((fromWall - startWall) / DAY / days) - 1);
  }
  for (let guard = 0; guard < 40_000; guard++, step++) {
    const { from, days } = periodDays(r, firstDay, step);
    if (from > toWall || from > until) break;
    for (const day of days) {
      const at = day + time;
      if (at <= startWall) continue;
      if (at > until || at > toWall) return out;
      if (r.count && made >= r.count) return out;
      made++;
      if (at >= fromWall) out.push(at);
    }
  }
  return out;
}

/** One guest of an event. */
export interface EventGuest {
  email: string;
  name: string;
  status: "accepted" | "tentative" | "declined" | "waiting";
}

export interface EventDetails {
  summary: string;
  description: string;
  location: string;
  /** Wall time in the event's zone. For an all-day event, midnight of the first day. */
  start: number;
  /** Wall time the event ends (not included). For an all-day event, midnight after the last day. */
  end: number;
  allDay: boolean;
  guests: EventGuest[];
}

/** An event as the calendar page and the server work with it, read from its calendar file. */
export interface CalendarEvent extends EventDetails {
  uid: string;
  tz: string;
  /** The zone an all-day event's reminders follow, when known. */
  homeTz: string;
  rule: string;
  /** Wall times that are skipped, and extra ones that were added. */
  skipped: number[];
  added: number[];
  /** Single dates of a repeating event that were changed. */
  changed: Array<EventDetails & { at: number; reminders: number[]; cancelled: boolean }>;
  organizer: { email: string; name: string } | null;
  /** Minutes before the start; below zero means after it (9:00 on an all-day event's day is -540). */
  reminders: number[];
  sequence: number;
  /** False when the event doesn't block the time (marked as free, or cancelled). */
  busy: boolean;
}

export interface Occurrence extends EventDetails {
  /** Which date of a repeating event this is ("" for a one-time event). */
  key: string;
  /** UTC moments. For an all-day event these are UTC midnights of its dates. */
  startMs: number;
  endMs: number;
  reminders: number[];
}

export const occurrenceKey = (wall: number) => new Date(wall).toISOString().slice(0, 19);

export function occurrenceWall(key: string): number | null {
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(key) ? Date.parse(`${key}Z`) : NaN;
  return Number.isFinite(at) ? at : null;
}

/** Every time an event happens that touches the range (UTC moments), soonest first. */
export function occurrencesBetween(ev: CalendarEvent, fromMs: number, toMs: number): Occurrence[] {
  const tz = ev.allDay ? "UTC" : ev.tz;
  const build = (d: EventDetails, at: number | null, reminders: number[]): Occurrence => {
    const zone = d.allDay ? "UTC" : ev.tz;
    return {
      summary: d.summary,
      description: d.description,
      location: d.location,
      guests: d.guests,
      allDay: d.allDay,
      start: d.start,
      end: d.end,
      key: at === null ? "" : occurrenceKey(at),
      startMs: wallToUtc(d.start, zone),
      endMs: wallToUtc(d.end, zone),
      reminders,
    };
  };
  const touches = (o: Occurrence) => o.startMs < toMs && (o.endMs > fromMs || (o.endMs === o.startMs && o.startMs >= fromMs));
  if (!ev.rule && !ev.added.length && !ev.changed.length) return [build(ev, null, ev.reminders)].filter(touches);

  const length = ev.end - ev.start;
  // A day of slack either side covers every zone offset.
  const starts = ev.rule
    ? ruleStarts(ev.rule, ev.start, fromMs - length - DAY, toMs + DAY, tz)
    : [ev.start];
  const changedAt = new Set(ev.changed.map((c) => c.at));
  const skipped = new Set(ev.skipped);
  const out: Occurrence[] = [];
  for (const at of new Set([...starts, ...ev.added])) {
    if (skipped.has(at) || changedAt.has(at)) continue;
    const o = build({ ...ev, start: at, end: at + length }, at, ev.reminders);
    if (touches(o)) out.push(o);
  }
  for (const c of ev.changed) {
    if (c.cancelled) continue;
    const o = build(c, c.at, c.reminders);
    if (touches(o)) out.push(o);
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}
