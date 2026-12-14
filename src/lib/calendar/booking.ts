/**
 * Booking page: a public link where other people pick a free time in
 * someone's calendar. The public side only ever learns which times are
 * free, never what the person's events are. A booking becomes a normal
 * event in their calendar.
 *
 * Paid only (Zinq Personal and business mailboxes), like throwaway
 * addresses: a public form on the Free tier would be one more thing to
 * abuse. State lives in a side table created lazily (AGENTS.md rule 5).
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getIndividualTierById } from "../free/personal";
import { eventToIcs } from "../dav/ical";

export const BOOKING_DURATIONS = [15, 30, 45, 60, 90] as const;
export const BOOKING_MAX_DAYS_AHEAD = 60;
export const BOOKING_MAX_PER_DAY = 20;

export interface BookingPage {
  slug: string;
  enabled: boolean;
  title: string;
  durationMin: number;
  /** 0 = Sunday ... 6 = Saturday, in the page's time zone. */
  weekdays: number[];
  /** Minutes after midnight, in the page's time zone. */
  startMin: number;
  endMin: number;
  timezone: string;
  noticeHours: number;
  daysAhead: number;
}

interface Row {
  user_id: string;
  slug: string;
  enabled: number;
  title: string;
  duration_min: number;
  weekdays: string;
  start_min: number;
  end_min: number;
  timezone: string;
  notice_hours: number;
  days_ahead: number;
}

const readyDbs = new WeakSet<object>();

function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS booking_pages (
      user_id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      enabled INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL DEFAULT '',
      duration_min INTEGER NOT NULL DEFAULT 30,
      weekdays TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
      start_min INTEGER NOT NULL DEFAULT 540,
      end_min INTEGER NOT NULL DEFAULT 1020,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      notice_hours INTEGER NOT NULL DEFAULT 4,
      days_ahead INTEGER NOT NULL DEFAULT 14
    )`
  ).run();
  // One row per booking made, to cap how many a page takes in a day.
  db.prepare("CREATE TABLE IF NOT EXISTS booking_log (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL)").run();
  readyDbs.add(db);
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function toPage(r: Row): BookingPage {
  let weekdays: number[] = [];
  try {
    weekdays = (JSON.parse(r.weekdays) as number[]).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  } catch {}
  return {
    slug: r.slug,
    enabled: Number(r.enabled) === 1,
    title: r.title,
    durationMin: Number(r.duration_min),
    weekdays,
    startMin: Number(r.start_min),
    endMin: Number(r.end_min),
    timezone: r.timezone,
    noticeHours: Number(r.notice_hours),
    daysAhead: Number(r.days_ahead),
  };
}

/** Why this person can't have a booking page, or "" when they can. */
export function bookingBlockedReason(db: DatabaseSync, userId: string): string {
  return getIndividualTierById(db, userId) === "free" ? "A booking page comes with Zinq Personal." : "";
}

export function getBookingPage(db: DatabaseSync, userId: string): BookingPage | null {
  ensureTable(db);
  const row = db.prepare("SELECT * FROM booking_pages WHERE user_id = ?").get(userId) as Row | undefined;
  return row ? toPage(row) : null;
}

export type BookingPageInput = Omit<BookingPage, "slug">;

export function saveBookingPage(
  db: DatabaseSync,
  userId: string,
  input: BookingPageInput
): { ok: true; page: BookingPage } | { ok: false; error: string; status: number } {
  ensureTable(db);
  const blocked = bookingBlockedReason(db, userId);
  if (blocked) return { ok: false, error: blocked, status: 403 };
  const bad = (error: string) => ({ ok: false as const, error, status: 400 });
  const title = input.title.trim().slice(0, 80);
  if (!title) return bad("Give the booking page a name, like \"Intro call\".");
  if (!(BOOKING_DURATIONS as readonly number[]).includes(input.durationMin)) return bad("Pick a meeting length from the list.");
  const weekdays = [...new Set(input.weekdays)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (weekdays.length === 0) return bad("Pick at least one day of the week.");
  const { startMin, endMin } = input;
  if (!Number.isInteger(startMin) || !Number.isInteger(endMin) || startMin < 0 || endMin > 1440) return bad("Those hours aren't valid.");
  if (endMin - startMin < input.durationMin) return bad("The hours are too short for one meeting.");
  if (!isValidTimezone(input.timezone)) return bad("That time zone isn't valid.");
  if (!Number.isInteger(input.noticeHours) || input.noticeHours < 0 || input.noticeHours > 168) return bad("Notice must be between 0 and 168 hours.");
  if (!Number.isInteger(input.daysAhead) || input.daysAhead < 1 || input.daysAhead > BOOKING_MAX_DAYS_AHEAD) {
    return bad(`People can book between 1 and ${BOOKING_MAX_DAYS_AHEAD} days ahead.`);
  }
  const existing = db.prepare("SELECT slug FROM booking_pages WHERE user_id = ?").get(userId) as { slug: string } | undefined;
  // The link is random so it can't be guessed from someone's name or address.
  const slug = existing?.slug || crypto.randomBytes(9).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x");
  const values = [input.enabled ? 1 : 0, title, input.durationMin, JSON.stringify(weekdays), startMin, endMin, input.timezone, input.noticeHours, input.daysAhead];
  if (existing) {
    db.prepare(
      "UPDATE booking_pages SET enabled = ?, title = ?, duration_min = ?, weekdays = ?, start_min = ?, end_min = ?, timezone = ?, notice_hours = ?, days_ahead = ? WHERE user_id = ?"
    ).run(...values, userId);
  } else {
    db.prepare(
      "INSERT INTO booking_pages (enabled, title, duration_min, weekdays, start_min, end_min, timezone, notice_hours, days_ahead, user_id, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(...values, userId, slug);
  }
  return { ok: true, page: getBookingPage(db, userId)! };
}

/** Offset of a time zone from UTC at a given moment, in milliseconds. */
function tzOffsetMs(tz: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The UTC moment of a wall-clock time (minutes after midnight) on a date in a time zone. */
export function zonedToUtc(year: number, month: number, day: number, minutes: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, 0, minutes);
  const first = guess - tzOffsetMs(tz, new Date(guess));
  return new Date(guess - tzOffsetMs(tz, new Date(first)));
}

interface PublicPage extends BookingPage {
  userId: string;
  ownerName: string;
  ownerEmail: string;
}

/** A switched-on page of an active, paid account; anything else looks like it doesn't exist. */
export function findPublicBookingPage(db: DatabaseSync, slug: string): PublicPage | null {
  ensureTable(db);
  if (!/^[a-z0-9]{6,40}$/.test(slug)) return null;
  const row = db
    .prepare(
      "SELECT b.*, u.name AS owner_name, u.email AS owner_email, u.status AS owner_status FROM booking_pages b JOIN users u ON u.id = b.user_id WHERE b.slug = ?"
    )
    .get(slug) as (Row & { owner_name: string; owner_email: string; owner_status: string }) | undefined;
  if (!row || Number(row.enabled) !== 1 || row.owner_status !== "active") return null;
  if (bookingBlockedReason(db, row.user_id)) return null;
  return { ...toPage(row), userId: row.user_id, ownerName: row.owner_name, ownerEmail: row.owner_email };
}

/** Free start times (ISO, UTC) on the page, soonest first. Busy times come from the person's own calendar. */
export function listFreeSlots(db: DatabaseSync, page: PublicPage, now = new Date()): string[] {
  const events = db
    .prepare("SELECT start_at, end_at, ics_raw FROM calendar_events WHERE user_id = ? AND all_day = 0")
    .all(page.userId) as unknown as Array<{ start_at: string; end_at: string; ics_raw: string }>;
  const windowEnd = now.getTime() + (page.daysAhead + 2) * 86_400_000;
  const busy = events
    .flatMap((e) => {
      const s = new Date(e.start_at).getTime();
      const end = new Date(e.end_at).getTime();
      if (!Number.isFinite(s) || !Number.isFinite(end)) return [];
      // A repeating event (weekly meeting, daily stand-up) is busy every time it happens.
      return repeatStarts(s, e.ics_raw || "", now.getTime() - (end - s), windowEnd).map((at) => [at, at + (end - s)] as const);
    })
    .filter(([, e]) => e > now.getTime());
  const earliest = now.getTime() + page.noticeHours * 3_600_000;
  const lengthMs = page.durationMin * 60_000;
  // "Today" in the page's time zone.
  const local = new Date(now.getTime() + tzOffsetMs(page.timezone, now));
  const slots: string[] = [];
  for (let i = 0; i <= page.daysAhead; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i));
    if (!page.weekdays.includes(day.getUTCDay())) continue;
    for (let m = page.startMin; m + page.durationMin <= page.endMin; m += page.durationMin) {
      const start = zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), m, page.timezone).getTime();
      if (start < earliest) continue;
      if (busy.some(([s, e]) => start < e && start + lengthMs > s)) continue;
      slots.push(new Date(start).toISOString());
    }
  }
  return slots;
}

const ICS_DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/**
 * Start times of an event between two moments, following the repeat rule in
 * its calendar data (daily, weekly, monthly or yearly, with an interval, an
 * end date, a count and chosen weekdays). An event that doesn't repeat gives
 * just its own start. Clock changes are not followed: a weekly event stays at
 * the same UTC time, which can be an hour off for part of the year.
 */
export function repeatStarts(startMs: number, icsRaw: string, fromMs: number, toMs: number): number[] {
  const line = /^RRULE:(.+)$/m.exec(icsRaw.replace(/\r\n[ \t]/g, "").replace(/\r/g, ""));
  if (!line) return [startMs];
  const rule = Object.fromEntries(
    line[1]
      .trim()
      .split(";")
      .map((p) => p.split("=") as [string, string])
      .filter((p) => p.length === 2)
  ) as Record<string, string>;
  const freq = rule.FREQ;
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return [startMs];
  const interval = Math.max(1, Number(rule.INTERVAL) || 1);
  const count = rule.COUNT ? Math.max(1, Number(rule.COUNT) || 1) : Infinity;
  let until = Infinity;
  if (rule.UNTIL) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?/.exec(rule.UNTIL);
    if (m) until = Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 23, m[5] ? +m[5] : 59, m[6] ? +m[6] : 59);
  }
  const DAY = 86_400_000;
  const start = new Date(startMs);
  const days =
    freq === "WEEKLY" && rule.BYDAY
      ? rule.BYDAY.split(",")
          .map((d) => ICS_DAYS.indexOf(d.trim().slice(-2)))
          .filter((d) => d >= 0)
      : [];
  const out: number[] = [];
  let made = 0;
  // Never loop forever on a rule that goes back years: 5000 steps covers 13 years of a daily event.
  for (let step = 0; step < 5000 && made < count; step++) {
    let batch: number[];
    if (freq === "DAILY") batch = [startMs + step * interval * DAY];
    else if (freq === "WEEKLY") {
      const week = startMs + step * interval * 7 * DAY;
      batch = days.length
        ? days.map((d) => week + (d - start.getUTCDay()) * DAY).filter((t) => t >= startMs).sort((a, b) => a - b)
        : [week];
    } else {
      const months = freq === "MONTHLY" ? step * interval : step * interval * 12;
      const d = new Date(startMs);
      d.setUTCMonth(start.getUTCMonth() + months);
      // The 31st doesn't exist in every month: skip the months it rolls over in.
      batch = d.getUTCDate() === start.getUTCDate() ? [d.getTime()] : [];
    }
    for (const at of batch) {
      if (at > until || at > toMs || made >= count) return out;
      made++;
      if (at >= fromMs) out.push(at);
    }
    if (batch.length && batch[0] > toMs) break;
  }
  return out;
}

export interface BookingRequest {
  startAt: string;
  name: string;
  email: string;
  note: string;
}

/**
 * Books one free time. The time must be one the page offers right now, so
 * a taken or made-up time is refused. Returns the new calendar event.
 */
export function bookSlot(
  db: DatabaseSync,
  page: PublicPage,
  calendarId: string,
  req: BookingRequest,
  now = new Date()
): { ok: true; eventId: string; startAt: string; endAt: string } | { ok: false; error: string; status: number } {
  const name = req.name.trim().slice(0, 80);
  const email = req.email.trim().toLowerCase().slice(0, 200);
  const note = req.note.trim().slice(0, 500);
  if (!name) return { ok: false, error: "Please enter your name.", status: 400 };
  // The name is repeated in emails we send, so it must not carry a link or line breaks.
  if (/[\r\n<>]|:\/\/|www\./i.test(name)) return { ok: false, error: "Please enter just your name, without links.", status: 400 };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Please enter a valid email address.", status: 400 };
  const startMs = new Date(req.startAt).getTime();
  const startIso = Number.isFinite(startMs) ? new Date(startMs).toISOString() : "";
  if (!startIso || !listFreeSlots(db, page, now).includes(startIso)) {
    return { ok: false, error: "That time was just taken. Please pick another.", status: 409 };
  }
  ensureTable(db);
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const recent = db.prepare("SELECT COUNT(*) AS n FROM booking_log WHERE user_id = ? AND created_at >= ?").get(page.userId, dayAgo) as
    | { n: number | string }
    | undefined;
  if (Number(recent?.n ?? 0) >= BOOKING_MAX_PER_DAY) {
    return { ok: false, error: "This page has had a lot of bookings today. Please try again tomorrow.", status: 429 };
  }
  const id = crypto.randomUUID();
  const uid = `booking-${id}@zinq.local`;
  const endIso = new Date(startMs + page.durationMin * 60_000).toISOString();
  const summary = `${page.title}: ${name}`.slice(0, 200);
  const description = [`Booked through your booking page by ${name} (${email}).`, note ? `Their note: ${note}` : ""].filter(Boolean).join("\n\n");
  const icsRaw = eventToIcs({ id, uid, summary, description, location: "", start_at: startIso, end_at: endIso, all_day: 0 });
  db.prepare(
    `INSERT INTO calendar_events (id, calendar_id, user_id, uid, summary, description, location, start_at, end_at, all_day, ics_raw, etag)
     VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, 0, ?, ?)`
  ).run(id, calendarId, page.userId, uid, summary, description, startIso, endIso, icsRaw, crypto.randomBytes(8).toString("hex"));
  db.prepare("INSERT INTO booking_log (id, user_id, created_at) VALUES (?, ?, ?)").run(id, page.userId, now.toISOString());
  return { ok: true, eventId: id, startAt: startIso, endAt: endIso };
}
