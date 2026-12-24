/**
 * Booking page: a public link where other people pick a free time in
 * someone's calendar. The public side only ever learns which times are
 * free, never what the person's events are. A booking becomes a normal
 * event in their calendar.
 *
 * Paid only (Zinq Personal and business mailboxes), like throwaway
 * addresses: a public form on the Free tier would be one more thing to
 * abuse. State lives in a side table created lazily.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getIndividualTierById } from "../free/personal";
import { occurrencesBetween } from "./recurrence";
import { buildNewEvent, EVENT_COLUMNS, eventOf, findEventRow, removeEvent, saveCalendar, type EventRow } from "./store";
import { isValidTimezone, tzOffsetMs, wallToUtc } from "./timezones";

export const BOOKING_DURATIONS = [15, 30, 45, 60, 90] as const;
export const BOOKING_MAX_DAYS_AHEAD = 60;
export const BOOKING_MAX_PER_DAY = 20;
/** Free minutes kept before and after each event, so meetings don't run back to back. */
export const BOOKING_BUFFERS = [0, 5, 10, 15, 30] as const;
/** A link name people pick themselves: 3 to 40 lowercase letters, digits and single dashes. */
const SLUG_RE = /^[a-z0-9](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$/;
/** Link names nobody can claim: they look official or could be mistaken for a Zinq page. */
const RESERVED_SLUGS = new Set([
  "admin", "administrator", "api", "app", "billing", "book", "booking", "calendar", "help", "info", "login", "mail",
  "no-reply", "noreply", "official", "postmaster", "root", "security", "settings", "signup", "staff", "support",
  "system", "team", "zinq", "zinqmail", "zinq-mail",
]);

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
  /** A short welcome text shown at the top of the public page. */
  intro: string;
  bufferMin: number;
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
  intro?: string | null;
  buffer_min?: number | string | null;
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
  // Link names a page used before. Old links keep working, and nobody else can claim them.
  db.prepare("CREATE TABLE IF NOT EXISTS booking_old_slugs (slug TEXT PRIMARY KEY, user_id TEXT NOT NULL)").run();
  const cols = (db.prepare("PRAGMA table_info(booking_pages)").all() as Array<{ name: string }>).map((c) => c.name);
  if (!cols.includes("intro")) db.exec("ALTER TABLE booking_pages ADD COLUMN intro TEXT NOT NULL DEFAULT ''");
  if (!cols.includes("buffer_min")) db.exec("ALTER TABLE booking_pages ADD COLUMN buffer_min INTEGER NOT NULL DEFAULT 0");
  readyDbs.add(db);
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
    intro: r.intro || "",
    bufferMin: Number(r.buffer_min || 0),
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

export type BookingPageInput = Omit<BookingPage, "slug" | "intro" | "bufferMin"> & {
  /** A link name the person picks, like "sam" for /book/sam. Empty keeps the current one. */
  slug?: string;
  intro?: string;
  bufferMin?: number;
};

/** Why a link name can't be used by this person, or "" when it can. */
export function slugProblem(db: DatabaseSync, userId: string, slug: string): string {
  ensureTable(db);
  if (!SLUG_RE.test(slug)) return "Use 3 to 40 lowercase letters, numbers or dashes, like \"sam-lee\".";
  if (RESERVED_SLUGS.has(slug)) return "That link name is reserved. Please pick another.";
  const page = db.prepare("SELECT user_id FROM booking_pages WHERE slug = ?").get(slug) as { user_id: string } | undefined;
  const old = db.prepare("SELECT user_id FROM booking_old_slugs WHERE slug = ?").get(slug) as { user_id: string } | undefined;
  if ((page && page.user_id !== userId) || (old && old.user_id !== userId)) return "Someone already uses that link name. Please pick another.";
  return "";
}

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
  const intro = (input.intro || "").replace(/\r/g, "").trim().slice(0, 300);
  const bufferMin = input.bufferMin ?? 0;
  if (!(BOOKING_BUFFERS as readonly number[]).includes(bufferMin)) return bad("Pick a break length from the list.");
  const existing = db.prepare("SELECT slug FROM booking_pages WHERE user_id = ?").get(userId) as { slug: string } | undefined;
  const wanted = (input.slug || "").trim().toLowerCase();
  if (wanted && wanted !== existing?.slug) {
    const problem = slugProblem(db, userId, wanted);
    if (problem) return bad(problem);
  }
  // Without a chosen name the link is random, so it can't be guessed from someone's name or address.
  const slug = wanted || existing?.slug || crypto.randomBytes(9).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x");
  const values = [input.enabled ? 1 : 0, title, input.durationMin, JSON.stringify(weekdays), startMin, endMin, input.timezone, input.noticeHours, input.daysAhead, intro, bufferMin, slug];
  if (existing) {
    db.prepare(
      "UPDATE booking_pages SET enabled = ?, title = ?, duration_min = ?, weekdays = ?, start_min = ?, end_min = ?, timezone = ?, notice_hours = ?, days_ahead = ?, intro = ?, buffer_min = ?, slug = ? WHERE user_id = ?"
    ).run(...values, userId);
    if (slug !== existing.slug) {
      // The old link keeps working, so links already shared don't break.
      db.prepare("DELETE FROM booking_old_slugs WHERE slug = ?").run(existing.slug);
      db.prepare("INSERT INTO booking_old_slugs (slug, user_id) VALUES (?, ?)").run(existing.slug, userId);
      db.prepare("DELETE FROM booking_old_slugs WHERE slug = ? AND user_id = ?").run(slug, userId);
    }
  } else {
    db.prepare(
      "INSERT INTO booking_pages (enabled, title, duration_min, weekdays, start_min, end_min, timezone, notice_hours, days_ahead, intro, buffer_min, slug, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(...values, userId);
    db.prepare("DELETE FROM booking_old_slugs WHERE slug = ? AND user_id = ?").run(slug, userId);
  }
  return { ok: true, page: getBookingPage(db, userId)! };
}

/** The UTC moment of a wall-clock time (minutes after midnight) on a date in a time zone. */
export function zonedToUtc(year: number, month: number, day: number, minutes: number, tz: string): Date {
  return new Date(wallToUtc(Date.UTC(year, month - 1, day, 0, minutes), tz));
}

interface PublicPage extends BookingPage {
  userId: string;
  ownerName: string;
  ownerEmail: string;
}

/** A switched-on page of an active, paid account; anything else looks like it doesn't exist. */
export function findPublicBookingPage(db: DatabaseSync, slug: string): PublicPage | null {
  ensureTable(db);
  slug = slug.toLowerCase();
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  const sql =
    "SELECT b.*, u.name AS owner_name, u.email AS owner_email, u.status AS owner_status FROM booking_pages b JOIN users u ON u.id = b.user_id WHERE ";
  const old = db.prepare("SELECT user_id FROM booking_old_slugs WHERE slug = ?").get(slug) as { user_id: string } | undefined;
  const row = (old ? db.prepare(`${sql}b.user_id = ?`).get(old.user_id) : db.prepare(`${sql}b.slug = ?`).get(slug)) as (Row & { owner_name: string; owner_email: string; owner_status: string }) | undefined;
  if (!row || Number(row.enabled) !== 1 || row.owner_status !== "active") return null;
  if (bookingBlockedReason(db, row.user_id)) return null;
  return { ...toPage(row), userId: row.user_id, ownerName: row.owner_name, ownerEmail: row.owner_email };
}

/** Free start times (ISO, UTC) on the page, soonest first. Busy times come from the person's own calendar. */
export function listFreeSlots(db: DatabaseSync, page: PublicPage, now = new Date()): string[] {
  const events = db.prepare(`SELECT ${EVENT_COLUMNS} FROM calendar_events WHERE user_id = ?`).all(page.userId) as unknown as EventRow[];
  const windowEnd = now.getTime() + (page.daysAhead + 2) * 86_400_000;
  // A repeating event (weekly meeting, daily stand-up) is busy every time it happens.
  const busy = events.flatMap((row) => {
    const ev = eventOf(row);
    if (!ev || !ev.busy) return [];
    return occurrencesBetween(ev, now.getTime(), windowEnd)
      .filter((o) => !o.allDay)
      .map((o) => [o.startMs, o.endMs] as const);
  });
  const gap = (page.bufferMin || 0) * 60_000;
  const earliest = now.getTime() + page.noticeHours * 3_600_000;
  const lengthMs = page.durationMin * 60_000;
  // "Today" in the page's time zone.
  const local = new Date(now.getTime() + tzOffsetMs(page.timezone, now.getTime()));
  const slots: string[] = [];
  for (let i = 0; i <= page.daysAhead; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i));
    if (!page.weekdays.includes(day.getUTCDay())) continue;
    for (let m = page.startMin; m + page.durationMin <= page.endMin; m += page.durationMin) {
      const start = zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), m, page.timezone).getTime();
      if (start < earliest) continue;
      if (busy.some(([s, e]) => start < e + gap && start + lengthMs > s - gap)) continue;
      slots.push(new Date(start).toISOString());
    }
  }
  return slots;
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
  const file = buildNewEvent({ summary, description, location: "", startAt: startIso, endAt: endIso, allDay: false }, { email: page.ownerEmail, name: page.ownerName }, uid);
  const saved = saveCalendar(db, { calendarId, userId: page.userId }, file);
  if (!saved) return { ok: false, error: "That time was just taken. Please pick another.", status: 409 };
  db.prepare("INSERT INTO booking_log (id, user_id, created_at) VALUES (?, ?, ?)").run(id, page.userId, now.toISOString());
  return { ok: true, eventId: saved.id, startAt: startIso, endAt: endIso };
}

export interface Booking {
  id: string;
  startAt: string;
  endAt: string;
  name: string;
  email: string;
  note: string;
}

/** Times people booked through the page, newest last. They live in the calendar as normal events. */
export function listBookings(db: DatabaseSync, userId: string): Booking[] {
  const rows = db
    .prepare("SELECT id, description, start_at, end_at FROM calendar_events WHERE user_id = ? AND uid LIKE 'booking-%@zinq.local' ORDER BY start_at")
    .all(userId) as unknown as Array<{ id: string; description: string; start_at: string; end_at: string }>;
  return rows.map((r) => {
    const who = /by (.+) \(([^()\s]+@[^()\s]+)\)\./.exec(r.description || "");
    const note = /Their note: ([\s\S]*)$/.exec(r.description || "");
    return { id: r.id, startAt: r.start_at, endAt: r.end_at, name: who?.[1] || "", email: who?.[2] || "", note: note?.[1] || "" };
  });
}

/** Cancels a booking: the event leaves the calendar. Returns it so the guest can be told. */
export function cancelBooking(db: DatabaseSync, userId: string, id: string): Booking | null {
  const booking = listBookings(db, userId).find((b) => b.id === id);
  if (!booking) return null;
  const row = findEventRow(db, id);
  if (row?.user_id === userId) removeEvent(db, row);
  return booking;
}
