/** Saving, changing and removing calendar events, for the web calendar, phones and invitations alike. */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  bumpSequence,
  eventBlocks,
  finishCalendar,
  mainBlock,
  newCalendar,
  readEvent,
  recurrenceWall,
  setGuests,
  setReminders,
  setSkipped,
  setText,
  setTimes,
  setWhen,
  touch,
  utcStamp,
} from "./event-ics";
import { copyBlock, getProp, parseIcs, setProp, writeIcs, type IcsBlock } from "./ics-doc";
import { formatRule, occurrenceWall, parseRule, ruleStarts, type CalendarEvent, type EventGuest } from "./recurrence";
import { syncEventReminder } from "./reminder-queue";
import { isValidTimezone, utcToWall, wallToUtc } from "./timezones";

const DAY = 86_400_000;

export interface EventRow {
  id: string;
  calendar_id: string;
  user_id: string;
  uid: string;
  summary: string;
  description: string;
  location: string;
  start_at: string;
  end_at: string;
  all_day: number | string;
  ics_raw?: string | null;
}

export const EVENT_COLUMNS = "id, calendar_id, user_id, uid, summary, description, location, start_at, end_at, all_day, ics_raw";

/**
 * Older all-day events were stored as midnight in the person's own zone, as a
 * UTC moment. The nearest UTC midnight is the date they meant.
 */
const nearestDay = (ms: number) => Math.round(ms / DAY) * DAY;

/** The calendar file of a stored event. Events saved before files were kept get one from their columns. */
export function calendarOf(row: EventRow): IcsBlock {
  const stored = row.ics_raw ? parseIcs(row.ics_raw) : null;
  const main = stored && (mainBlock(stored) || eventBlocks(stored)[0]);
  const allDay = Number(row.all_day) === 1;
  if (stored && main && getProp(main, "DTSTART") && (!allDay || /^\d{8}$/.test(getProp(main, "DTSTART")!.value.trim()))) return stored;
  const cal = newCalendar(row.uid);
  const ev = cal.blocks[0];
  let start = Date.parse(row.start_at);
  let end = Date.parse(row.end_at);
  if (!Number.isFinite(start)) start = 0;
  if (!Number.isFinite(end) || end < start) end = start;
  if (allDay) {
    start = nearestDay(start);
    end = Math.max(nearestDay(end + 1000), start + DAY);
  }
  setTimes(ev, start, end, "UTC", allDay);
  setText(ev, row);
  touch(ev);
  return cal;
}

export function eventOf(row: EventRow): CalendarEvent | null {
  const ev = readEvent(calendarOf(row));
  return ev && { ...ev, uid: row.uid };
}

/** Phones compare this mark to know that the calendar changed. */
export function touchCalendar(db: DatabaseSync, calendarId: string) {
  db.prepare("UPDATE calendars SET ctag = ?, updated_at = ? WHERE id = ?").run(
    crypto.randomBytes(8).toString("hex"),
    new Date().toISOString(),
    calendarId
  );
}

export function findEventRow(db: DatabaseSync, id: string): EventRow | undefined {
  return db.prepare(`SELECT ${EVENT_COLUMNS} FROM calendar_events WHERE id = ?`).get(id) as EventRow | undefined;
}

/** Stores a calendar file as one event (a repeating event is one row). Null when it holds no usable event. */
export function saveCalendar(
  db: DatabaseSync,
  target: { id?: string; calendarId: string; userId: string },
  cal: IcsBlock,
  opts: { raw?: string; uid?: string; now?: Date } = {}
): { id: string; uid: string; etag: string; created: boolean } | null {
  const ev = readEvent(cal);
  const uid = ev?.uid || opts.uid || "";
  if (!ev || !uid) return null;
  const nowIso = (opts.now || new Date()).toISOString();
  const etag = crypto.randomBytes(8).toString("hex");
  const zone = ev.allDay ? "UTC" : ev.tz;
  const existing = target.id
    ? { id: target.id }
    : (db.prepare("SELECT id FROM calendar_events WHERE calendar_id = ? AND uid = ?").get(target.calendarId, uid) as { id: string } | undefined);
  const values = [
    ev.summary.slice(0, 500),
    ev.description.slice(0, 8000),
    ev.location.slice(0, 1000),
    new Date(wallToUtc(ev.start, zone)).toISOString(),
    new Date(wallToUtc(ev.end, zone)).toISOString(),
    ev.allDay ? 1 : 0,
    ev.rule,
    opts.raw ?? writeIcs(finishCalendar(cal)),
    etag,
    nowIso,
  ];
  const id = existing?.id || crypto.randomUUID();
  if (existing) {
    db.prepare(
      `UPDATE calendar_events SET summary = ?, description = ?, location = ?, start_at = ?, end_at = ?, all_day = ?, rrule = ?,
         ics_raw = ?, etag = ?, updated_at = ? WHERE id = ?`
    ).run(...values, id);
  } else {
    db.prepare(
      `INSERT INTO calendar_events (summary, description, location, start_at, end_at, all_day, rrule, ics_raw, etag, updated_at,
         created_at, id, calendar_id, user_id, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(...values, nowIso, id, target.calendarId, target.userId, uid);
  }
  touchCalendar(db, target.calendarId);
  syncEventReminder(db, { id, user_id: target.userId }, ev, (opts.now || new Date()).getTime());
  return { id, uid, etag, created: !existing };
}

export function removeEvent(db: DatabaseSync, row: Pick<EventRow, "id" | "calendar_id">) {
  db.prepare("DELETE FROM calendar_events WHERE id = ?").run(row.id);
  syncEventReminder(db, { id: row.id, user_id: "" }, null);
  touchCalendar(db, row.calendar_id);
}

export type EditScope = "this" | "following" | "all";

export interface EventInput {
  summary: string;
  description: string;
  location: string;
  /** ISO moments, or plain dates (the last day included) for an all-day event. */
  startAt: string;
  endAt: string;
  allDay: boolean;
  timezone?: string;
  /** Left out: stays as it is. "" means it doesn't repeat. */
  repeat?: string;
  reminders?: number[];
  guests?: Array<{ email: string; name: string }>;
}

export class CalendarInputError extends Error {}

/** Start and end as wall time in the event's zone; for all-day events the end is the midnight after the last day. */
function readTimes(input: EventInput, tz: string): { start: number; end: number } {
  if (input.allDay) {
    const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : nearestDay(Date.parse(v)));
    const start = day(input.startAt);
    const end = /^\d{4}-\d{2}-\d{2}$/.test(input.endAt) ? day(input.endAt) + DAY : nearestDay(Date.parse(input.endAt) + 1000);
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new CalendarInputError("Those dates aren't valid.");
    if (end <= start) throw new CalendarInputError("The last day can't be before the first day.");
    return { start, end };
  }
  const start = Date.parse(input.startAt);
  const end = Date.parse(input.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new CalendarInputError("Those times aren't valid.");
  if (end < start) throw new CalendarInputError("End time must be after start time.");
  const wallStart = utcToWall(start, tz);
  return { start: wallStart, end: wallStart + (end - start) };
}

/** The rule in the form we store, or "" for none. An end date is kept as the last moment of that day in the event's zone. */
function readRepeat(text: string, tz: string, allDay: boolean): string {
  if (!text.trim()) return "";
  const rule = parseRule(text);
  if (!rule) throw new CalendarInputError("That repeat setting isn't valid.");
  if (/^\d{8}$/.test(rule.until)) rule.until = untilValue(Date.parse(`${rule.until.slice(0, 4)}-${rule.until.slice(4, 6)}-${rule.until.slice(6, 8)}T00:00:00Z`) + DAY - 1000, tz, allDay);
  return formatRule(rule);
}

/** "Weekly on Tuesday" made on a Monday starts that Tuesday, not on the Monday as well. */
function firstMatch(rule: string, start: number): number {
  const r = parseRule(rule);
  if (r?.freq !== "WEEKLY" || !r.byDay.length) return start;
  for (let i = 0; i < 7; i++) if (r.byDay.some((d) => d.day === new Date(start + i * DAY).getUTCDay())) return start + i * DAY;
  return start;
}

const untilValue = (wall: number, tz: string, allDay: boolean) =>
  allDay ? new Date(wall).toISOString().slice(0, 10).replace(/-/g, "") : utcStamp(wallToUtc(wall, tz));

function fillEvent(ev: IcsBlock, input: EventInput, times: { start: number; end: number }, tz: string, organizer: { email: string; name: string }, guests: EventGuest[] | null) {
  setText(ev, input);
  setTimes(ev, times.start, times.end, tz, input.allDay);
  if (input.reminders) setReminders(ev, input.reminders);
  if (input.timezone && isValidTimezone(input.timezone)) setProp(ev, "X-ZINQ-TZ", input.timezone);
  if (guests) setGuests(ev, organizer, guests);
  touch(ev);
}

export function buildNewEvent(input: EventInput, organizer: { email: string; name: string }, uid = `${crypto.randomUUID()}@zinq.local`): IcsBlock {
  const cal = newCalendar(uid);
  const ev = cal.blocks[0];
  const repeatTz = input.timezone && isValidTimezone(input.timezone) ? input.timezone : "UTC";
  // One-time events are stored in UTC, which every calendar app reads the same way.
  const tz = input.repeat && !input.allDay ? repeatTz : "UTC";
  const guests = (input.guests || []).map((g) => ({ ...g, status: "waiting" as const }));
  const rule = readRepeat(input.repeat || "", tz, input.allDay);
  const times = readTimes(input, tz);
  const start = firstMatch(rule, times.start);
  fillEvent(ev, input, { start, end: start + times.end - times.start }, tz, organizer, guests);
  if (rule) setProp(ev, "RRULE", rule);
  setProp(ev, "SEQUENCE", "0");
  return finishCalendar(cal);
}

export interface EditResult {
  /** The event as it is now; null when it was removed. */
  after: IcsBlock | null;
  /** A second event: the later dates, split off into their own series. */
  split?: IcsBlock;
  /** For a change to one date: which one (wall time in the event's zone). */
  only?: number;
  /** The time, place, title, notes or repeat changed, so guests need to know. */
  notify: boolean;
}

/** Ends a series just before a date. */
function endBefore(cal: IcsBlock, ev: CalendarEvent, at: number) {
  const main = mainBlock(cal)!;
  const rule = parseRule(ev.rule);
  if (rule) {
    rule.count = null;
    rule.until = untilValue(ev.allDay ? at - DAY : at - 1000, ev.tz, ev.allDay);
    setProp(main, "RRULE", formatRule(rule));
  }
  setSkipped(main, ev.skipped.filter((w) => w < at), ev.tz, ev.allDay);
  setAdded(main, ev.added.filter((w) => w < at), ev);
  dropChanged(cal, ev.tz, (w) => w >= at);
}

function setAdded(main: IcsBlock, walls: number[], ev: CalendarEvent) {
  setProp(main, "RDATE", null);
  if (!walls.length) return;
  const value = walls.map((w) => (ev.allDay ? new Date(w).toISOString().slice(0, 10).replace(/-/g, "") : utcStamp(wallToUtc(w, ev.tz)))).join(",");
  setProp(main, "RDATE", value, ev.allDay ? ";VALUE=DATE" : "");
}

function dropChanged(cal: IcsBlock, tz: string, drop: (wall: number) => boolean) {
  cal.blocks = cal.blocks.filter((b) => {
    if (b.name !== "VEVENT") return true;
    const at = recurrenceWall(b, tz);
    return at === null || !drop(at);
  });
}

const dayOf = (wall: number) => Math.floor(wall / DAY) * DAY;

/**
 * Applies the event form to a stored event. `occurrence` says which date of a
 * repeating event the form was opened on, `scope` how far the change reaches.
 */
export function editEvent(
  stored: IcsBlock,
  input: EventInput,
  opts: { scope: EditScope; occurrence?: string; organizer: { email: string; name: string } }
): EditResult {
  const cal = copyBlock(stored);
  const ev = readEvent(cal);
  if (!ev) throw new CalendarInputError("This event can't be changed.");
  let main = mainBlock(cal) || eventBlocks(cal)[0];
  const at = opts.occurrence ? occurrenceWall(opts.occurrence) : null;
  const opened = at === null ? null : ev.changed.find((c) => c.at === at) || { ...ev, start: at, end: at + (ev.end - ev.start) };
  let scope: EditScope = ev.rule && at !== null ? opts.scope : "all";
  if (scope === "following" && at !== null && at <= ev.start) scope = "all";

  // An event that starts repeating moves from UTC to the person's zone, so it keeps its local time all year.
  const wantsRepeat = input.repeat === undefined ? Boolean(ev.rule) : Boolean(input.repeat.trim());
  const homeTz = input.timezone && isValidTimezone(input.timezone) ? input.timezone : "UTC";
  const tz = input.allDay ? "UTC" : ev.rule && !ev.allDay ? ev.tz : wantsRepeat ? homeTz : ev.allDay ? "UTC" : ev.tz;
  const times = readTimes(input, tz);
  const rule = input.repeat === undefined ? ev.rule : readRepeat(input.repeat, tz, input.allDay);
  const ruleChanged = normalRule(rule) !== normalRule(ev.rule);

  const known = new Map(ev.guests.map((g) => [g.email, g]));
  const compare = opened || ev;
  const moved = compare.allDay !== input.allDay || compare.start !== times.start || compare.end !== times.end || (tz !== ev.tz && !input.allDay && !ev.allDay);
  const reworded = compare.summary !== input.summary || compare.location !== input.location || compare.description !== input.description;
  const guests: EventGuest[] | null = input.guests
    ? input.guests.map((g) => {
        const before = known.get(g.email);
        // A new time needs a new answer.
        return before && !moved && !ruleChanged ? before : { email: g.email, name: g.name || before?.name || "", status: "waiting" };
      })
    : moved || ruleChanged
      ? ev.guests.length
        ? ev.guests.map((g) => ({ ...g, status: "waiting" as const }))
        : null
      : null;

  if (scope === "this" && at !== null) {
    const old = eventBlocks(cal).find((b) => b !== main && recurrenceWall(b, ev.tz) === at);
    const one = old || copyBlock(main);
    if (!old) {
      for (const name of ["RRULE", "EXDATE", "RDATE"]) setProp(one, name, null);
      cal.blocks.push(one);
    }
    setWhen(one, "RECURRENCE-ID", at, ev.tz, ev.allDay);
    fillEvent(one, input, times, input.allDay ? "UTC" : ev.tz, opts.organizer, moved && ev.guests.length ? guests : null);
    if (moved || reworded) setProp(one, "SEQUENCE", String(Math.max(ev.sequence, Number(getProp(one, "SEQUENCE")?.value) || 0) + 1));
    return { after: finishCalendar(cal), only: at, notify: moved || reworded };
  }

  // How the form moved the date it was opened on; the rest of the series moves with it.
  const from = opened ? opened.start : ev.start;
  const shift = dayOf(times.start) - dayOf(from);
  const timeOfDay = times.start - dayOf(times.start);
  const move = (wall: number) => dayOf(wall) + shift + timeOfDay;
  const length = times.end - times.start;
  const timesMoved = shift !== 0 || timeOfDay !== from - dayOf(from) || input.allDay !== ev.allDay;

  const rewrite = (target: IcsBlock, start: number, wantedRule: string) => {
    main = mainBlock(target) || eventBlocks(target)[0];
    if (ruleChanged) start = firstMatch(wantedRule, start);
    fillEvent(main, input, { start, end: start + length }, tz, opts.organizer, guests);
    setProp(main, "RRULE", wantedRule || null);
    if (!wantedRule || ruleChanged) {
      setSkipped(main, [], tz, input.allDay);
      setProp(main, "RDATE", null);
      dropChanged(target, ev.tz, () => true);
    } else if (timesMoved) {
      setSkipped(main, ev.skipped.map(move), tz, input.allDay);
      setAdded(main, ev.added.map(move), { ...ev, tz, allDay: input.allDay });
      for (const b of eventBlocks(target)) {
        const wall = recurrenceWall(b, ev.tz);
        if (b !== main && wall !== null) setWhen(b, "RECURRENCE-ID", move(wall), tz, input.allDay);
      }
    }
  };

  if (scope === "following" && at !== null) {
    const later = copyBlock(cal);
    const uid = `${crypto.randomUUID()}@zinq.local`;
    let laterRule = rule;
    const parsed = parseRule(rule);
    // The dates before the split already used up part of the count, unless a new count was chosen.
    if (parsed?.count && parsed.count === parseRule(ev.rule)?.count) {
      parsed.count = Math.max(1, parsed.count - ruleStarts(ev.rule, ev.start, ev.start, at - 1, ev.tz).length);
      laterRule = formatRule(parsed);
    }
    dropChanged(later, ev.tz, (w) => w < at);
    rewrite(later, times.start, laterRule);
    for (const b of eventBlocks(later)) {
      setProp(b, "UID", uid);
      setProp(b, "SEQUENCE", "0");
    }
    const laterMain = mainBlock(later)!;
    if (laterRule && !ruleChanged) setSkipped(laterMain, ev.skipped.filter((w) => w >= at).map(move), tz, input.allDay);
    endBefore(cal, ev, at);
    const kept = mainBlock(cal)!;
    touch(kept);
    bumpSequence(kept);
    return { after: finishCalendar(cal), split: finishCalendar(later), notify: true };
  }

  rewrite(cal, opened && rule ? move(ev.start) : times.start, rule);
  const notify = moved || reworded || ruleChanged;
  if (notify) bumpSequence(main);
  return { after: finishCalendar(cal), notify };
}

/** Rules compared by meaning, so another app's spelling of the same rule doesn't count as a change. */
function normalRule(text: string): string {
  const rule = parseRule(text);
  return rule ? formatRule(rule) : text;
}

export function deleteFromEvent(stored: IcsBlock, scope: EditScope, occurrence?: string): EditResult {
  const cal = copyBlock(stored);
  const ev = readEvent(cal);
  const at = occurrence ? occurrenceWall(occurrence) : null;
  const main = mainBlock(cal);
  if (!ev || !main || !ev.rule || at === null || scope === "all" || (scope === "following" && at <= ev.start)) return { after: null, notify: true };
  if (scope === "this") {
    dropChanged(cal, ev.tz, (w) => w === at);
    setSkipped(main, [...ev.skipped, at], ev.tz, ev.allDay);
    touch(main);
    bumpSequence(main);
    return { after: finishCalendar(cal), only: at, notify: true };
  }
  endBefore(cal, ev, at);
  touch(main);
  bumpSequence(main);
  return { after: finishCalendar(cal), notify: true };
}
