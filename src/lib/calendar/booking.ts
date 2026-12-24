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
import { createMeeting, deleteMeeting, isMeetingApp, MEETING_APP_NAMES, meetingConnection, moveMeeting } from "./meeting-links";
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getIndividualTierById } from "../free/personal";
import { occurrencesBetween } from "./recurrence";
import { buildNewEvent, calendarOf, EVENT_COLUMNS, eventOf, findEventRow, removeEvent, saveCalendar, type EventRow } from "./store";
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
  /** Dates nobody can book ("2026-12-31"), in the page's time zone. */
  daysOff: string[];
  /** Hide "Zinq Mail" on the public page and in the guest's emails (Business and up). */
  hideBranding: boolean;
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
  days_off?: string | null;
  hide_branding?: number | string | null;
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
  if (!cols.includes("days_off")) db.exec("ALTER TABLE booking_pages ADD COLUMN days_off TEXT NOT NULL DEFAULT '[]'");
  if (!cols.includes("hide_branding")) db.exec("ALTER TABLE booking_pages ADD COLUMN hide_branding INTEGER NOT NULL DEFAULT 0");
  // Meeting types: each has its own link (/book/<page>/<type>), length, questions and place.
  db.prepare(
    `CREATE TABLE IF NOT EXISTS booking_types (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 30,
      intro TEXT NOT NULL DEFAULT '',
      location_kind TEXT NOT NULL DEFAULT '',
      location_value TEXT NOT NULL DEFAULT '',
      questions TEXT NOT NULL DEFAULT '[]',
      max_per_day INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 0,
      UNIQUE (user_id, slug)
    )`
  ).run();
  // One row per booking: who booked, their answers, and the secret for their change-or-cancel link.
  db.prepare(
    `CREATE TABLE IF NOT EXISTS booking_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      answers TEXT NOT NULL DEFAULT '[]',
      location TEXT NOT NULL DEFAULT '',
      token TEXT NOT NULL UNIQUE,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      cancelled_at TEXT NOT NULL DEFAULT ''
    )`
  ).run();
  // Guest reminders: hours before the meeting per type, and which ones a booking already got.
  const typeCols = (db.prepare("PRAGMA table_info(booking_types)").all() as Array<{ name: string }>).map((c) => c.name);
  if (!typeCols.includes("reminders")) db.exec("ALTER TABLE booking_types ADD COLUMN reminders TEXT NOT NULL DEFAULT '[24]'");
  const entryCols = (db.prepare("PRAGMA table_info(booking_entries)").all() as Array<{ name: string }>).map((c) => c.name);
  if (!entryCols.includes("reminded")) db.exec("ALTER TABLE booking_entries ADD COLUMN reminded TEXT NOT NULL DEFAULT '[]'");
  // The Google Meet or Zoom meeting made for a booking, so it can be moved or deleted later.
  if (!entryCols.includes("meeting_app")) db.exec("ALTER TABLE booking_entries ADD COLUMN meeting_app TEXT NOT NULL DEFAULT ''");
  if (!entryCols.includes("meeting_id")) db.exec("ALTER TABLE booking_entries ADD COLUMN meeting_id TEXT NOT NULL DEFAULT ''");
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
    daysOff: parseList(r.days_off).filter((d): d is string => typeof d === "string" && DATE_RE.test(d)),
    hideBranding: Number(r.hide_branding || 0) === 1,
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseList(raw: string | null | undefined): unknown[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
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

export type BookingPageInput = Omit<BookingPage, "slug" | "intro" | "bufferMin" | "daysOff" | "hideBranding"> & {
  /** A link name the person picks, like "sam" for /book/sam. Empty keeps the current one. */
  slug?: string;
  intro?: string;
  bufferMin?: number;
  daysOff?: string[];
  hideBranding?: boolean;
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
  const daysOff = [...new Set((input.daysOff || []).filter((d) => DATE_RE.test(d)))].sort().slice(-200);
  const hideBranding = input.hideBranding ? 1 : 0;
  const existing = db.prepare("SELECT slug FROM booking_pages WHERE user_id = ?").get(userId) as { slug: string } | undefined;
  const wanted = (input.slug || "").trim().toLowerCase();
  if (wanted && wanted !== existing?.slug) {
    const problem = slugProblem(db, userId, wanted);
    if (problem) return bad(problem);
  }
  // Without a chosen name the link is random, so it can't be guessed from someone's name or address.
  const slug = wanted || existing?.slug || crypto.randomBytes(9).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x");
  const values = [input.enabled ? 1 : 0, title, input.durationMin, JSON.stringify(weekdays), startMin, endMin, input.timezone, input.noticeHours, input.daysAhead, intro, bufferMin, JSON.stringify(daysOff), hideBranding, slug];
  if (existing) {
    db.prepare(
      "UPDATE booking_pages SET enabled = ?, title = ?, duration_min = ?, weekdays = ?, start_min = ?, end_min = ?, timezone = ?, notice_hours = ?, days_ahead = ?, intro = ?, buffer_min = ?, days_off = ?, hide_branding = ?, slug = ? WHERE user_id = ?"
    ).run(...values, userId);
    if (slug !== existing.slug) {
      // The old link keeps working, so links already shared don't break.
      db.prepare("DELETE FROM booking_old_slugs WHERE slug = ?").run(existing.slug);
      db.prepare("INSERT INTO booking_old_slugs (slug, user_id) VALUES (?, ?)").run(existing.slug, userId);
      db.prepare("DELETE FROM booking_old_slugs WHERE slug = ? AND user_id = ?").run(slug, userId);
    }
  } else {
    db.prepare(
      "INSERT INTO booking_pages (enabled, title, duration_min, weekdays, start_min, end_min, timezone, notice_hours, days_ahead, intro, buffer_min, days_off, hide_branding, slug, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(...values, userId);
    db.prepare("DELETE FROM booking_old_slugs WHERE slug = ? AND user_id = ?").run(slug, userId);
  }
  // The page's name and length are those of its first meeting type.
  const first = listBookingTypes(db, userId)[0];
  if (first && (first.title !== title || first.durationMin !== input.durationMin)) {
    db.prepare("UPDATE booking_types SET title = ?, duration_min = ? WHERE id = ?").run(title, input.durationMin, first.id);
  }
  return { ok: true, page: getBookingPage(db, userId)! };
}

/** The UTC moment of a wall-clock time (minutes after midnight) on a date in a time zone. */
export function zonedToUtc(year: number, month: number, day: number, minutes: number, tz: string): Date {
  return new Date(wallToUtc(Date.UTC(year, month - 1, day, 0, minutes), tz));
}

export interface PublicPage extends BookingPage {
  userId: string;
  ownerName: string;
  ownerEmail: string;
  /** The meeting type being booked; title, length and welcome text above are its own. */
  type: BookingType;
}

/**
 * A switched-on page of an active, paid account; anything else looks like it
 * doesn't exist. Without a type name it is the first meeting type that is on.
 */
export function findPublicBookingPage(db: DatabaseSync, slug: string, typeSlug = ""): PublicPage | null {
  ensureTable(db);
  slug = slug.toLowerCase();
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  const sql =
    "SELECT b.*, u.name AS owner_name, u.email AS owner_email, u.status AS owner_status FROM booking_pages b JOIN users u ON u.id = b.user_id WHERE ";
  const old = db.prepare("SELECT user_id FROM booking_old_slugs WHERE slug = ?").get(slug) as { user_id: string } | undefined;
  const row = (old ? db.prepare(`${sql}b.user_id = ?`).get(old.user_id) : db.prepare(`${sql}b.slug = ?`).get(slug)) as (Row & { owner_name: string; owner_email: string; owner_status: string }) | undefined;
  if (!row || Number(row.enabled) !== 1 || row.owner_status !== "active") return null;
  if (bookingBlockedReason(db, row.user_id)) return null;
  const types = listBookingTypes(db, row.user_id).filter((t) => t.enabled);
  const type = typeSlug ? types.find((t) => t.slug === typeSlug.toLowerCase()) : types[0];
  if (!type) return null;
  const page = toPage(row);
  return {
    ...page,
    title: type.title,
    durationMin: type.durationMin,
    intro: type.intro || page.intro,
    userId: row.user_id,
    ownerName: row.owner_name,
    ownerEmail: row.owner_email,
    type,
  };
}

/** The meeting types on a page that is on, for the page that lists them. */
export function publicBookingTypes(db: DatabaseSync, page: PublicPage): BookingType[] {
  return listBookingTypes(db, page.userId).filter((t) => t.enabled);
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
  const daysOff = new Set(page.daysOff || []);
  for (let i = 0; i <= page.daysAhead; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i));
    if (!page.weekdays.includes(day.getUTCDay())) continue;
    if (daysOff.has(day.toISOString().slice(0, 10))) continue;
    if (page.type?.maxPerDay && bookedOnDay(db, page, day) >= page.type.maxPerDay) continue;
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
  /** Answers to the meeting type's questions, in the same order. */
  answers?: string[];
  /** The guest's number, for a phone call. */
  phone?: string;
  /** Moving a booking keeps the guest's change-or-cancel link. */
  keepToken?: string;
  /** Moving a booking keeps its video room, so the link the guest saved still works. */
  keepLocation?: string;
  /** The Google Meet or Zoom meeting this booking uses. */
  meeting?: { app: string; id: string; link: string };
}

/** Checks what the guest filled in, before anything is made for it. */
function readGuest(page: PublicPage, req: BookingRequest) {
  const bad = (error: string) => ({ ok: false as const, error, status: 400 });
  const name = req.name.trim().slice(0, 80);
  const email = req.email.trim().toLowerCase().slice(0, 200);
  const note = req.note.trim().slice(0, 500);
  if (!name) return bad("Please enter your name.");
  // The name is repeated in emails we send, so it must not carry a link or line breaks.
  if (/[\r\n<>]|:\/\/|www\./i.test(name)) return bad("Please enter just your name, without links.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad("Please enter a valid email address.");
  const answers: BookingAnswer[] = [];
  const questions = page.type?.questions || [];
  for (let i = 0; i < questions.length; i++) {
    const value = String(req.answers?.[i] ?? "").replace(/\r/g, "").trim().slice(0, 500);
    if (questions[i].required && !value) return bad(`Please answer: ${questions[i].label}`);
    if (value) answers.push({ label: questions[i].label, value });
  }
  const phone = String(req.phone || "").trim().slice(0, 40);
  if (page.type?.locationKind === "phone" && !/^\+?[0-9 ()./-]{6,40}$/.test(phone)) return bad("Please enter a phone number we can call.");
  return { ok: true as const, name, email, note, answers, phone };
}

/** The asked-for start when it is free right now, else "". */
function freeStart(db: DatabaseSync, page: PublicPage, startAt: string, now: Date): string {
  const ms = new Date(startAt).getTime();
  const iso = Number.isFinite(ms) ? new Date(ms).toISOString() : "";
  return iso && listFreeSlots(db, page, now).includes(iso) ? iso : "";
}

/**
 * Books a time and, when the meeting type uses Google Meet or Zoom, makes a
 * new meeting for it first. If that fails the booking still goes through with
 * a free video room, and missedApp names the app so the owner can be told.
 */
export async function bookWithMeeting(db: DatabaseSync, page: PublicPage, calendarId: string, req: BookingRequest) {
  const kind = page.type.locationKind;
  const now = new Date();
  // Nothing is made at Google or Zoom for a request that would be refused anyway.
  const start = isMeetingApp(kind) && readGuest(page, req).ok && !tooManyToday(db, page.userId, now) ? freeStart(db, page, req.startAt, now) : "";
  const meeting = isMeetingApp(kind) && start
    ? await createMeeting(db, page.userId, kind, { title: `${page.title}: ${req.name.trim()}`, startAt: start, durationMin: page.durationMin })
    : null;
  const res = bookSlot(db, page, calendarId, { ...req, ...(meeting ? { meeting } : {}) });
  // Someone else took the time while the meeting was being made.
  if (!res.ok && meeting) void deleteMeeting(db, page.userId, meeting);
  return res.ok ? { ...res, missedApp: isMeetingApp(kind) && !meeting ? MEETING_APP_NAMES[kind] : "" } : res;
}

/** The meeting made for a booking, if any. */
function meetingOf(db: DatabaseSync, id: string): { app: string; id: string } {
  const row = db.prepare("SELECT meeting_app, meeting_id FROM booking_entries WHERE id = ?").get(id) as { meeting_app: string; meeting_id: string } | undefined;
  return { app: row?.meeting_app || "", id: row?.meeting_id || "" };
}

/** After a booking is cancelled: its Zoom meeting goes too. */
export function dropMeeting(db: DatabaseSync, userId: string, bookingId: string): void {
  void deleteMeeting(db, userId, meetingOf(db, bookingId));
}

function tooManyToday(db: DatabaseSync, userId: string, now: Date): boolean {
  ensureTable(db);
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const recent = db.prepare("SELECT COUNT(*) AS n FROM booking_log WHERE user_id = ? AND created_at >= ?").get(userId, dayAgo) as
    | { n: number | string }
    | undefined;
  return Number(recent?.n ?? 0) >= BOOKING_MAX_PER_DAY;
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
):
  | { ok: true; eventId: string; startAt: string; endAt: string; token: string; location: string; answers: BookingAnswer[] }
  | { ok: false; error: string; status: number } {
  const guest = readGuest(page, req);
  if (!guest.ok) return guest;
  const { name, email, note, answers, phone } = guest;
  const location = req.meeting?.link || req.keepLocation || meetingLocation(page.type, phone);
  const startIso = freeStart(db, page, req.startAt, now);
  if (!startIso) return { ok: false, error: "That time was just taken. Please pick another.", status: 409 };
  if (tooManyToday(db, page.userId, now)) {
    return { ok: false, error: "This page has had a lot of bookings today. Please try again tomorrow.", status: 429 };
  }
  const id = crypto.randomUUID();
  const uid = `booking-${id}@zinq.local`;
  const endIso = new Date(new Date(startIso).getTime() + page.durationMin * 60_000).toISOString();
  const summary = `${page.title}: ${name}`.slice(0, 200);
  const description = [
    `Booked through your booking page by ${name} (${email}).`,
    ...answers.map((a) => `${a.label}: ${a.value}`),
    note ? `Their note: ${note}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const file = buildNewEvent({ summary, description, location, startAt: startIso, endAt: endIso, allDay: false }, { email: page.ownerEmail, name: page.ownerName }, uid);
  const saved = saveCalendar(db, { calendarId, userId: page.userId }, file, { now });
  if (!saved) return { ok: false, error: "That time was just taken. Please pick another.", status: 409 };
  db.prepare("INSERT INTO booking_log (id, user_id, created_at) VALUES (?, ?, ?)").run(id, page.userId, now.toISOString());
  const eventId = saved.id;
  const token = req.keepToken || crypto.randomBytes(18).toString("base64url");
  db.prepare(
    `INSERT INTO booking_entries (id, user_id, type_id, name, email, note, answers, location, token, start_at, end_at, created_at, meeting_app, meeting_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(eventId, page.userId, page.type?.id || "", name, email, note, JSON.stringify(answers), location, token, startIso, endIso, now.toISOString(), req.meeting?.app || "", req.meeting?.id || "");
  return { ok: true, eventId, startAt: startIso, endAt: endIso, token, location, answers };
}

export interface BookingAnswer {
  label: string;
  value: string;
}

export interface Booking {
  id: string;
  startAt: string;
  endAt: string;
  name: string;
  email: string;
  note: string;
  typeId: string;
  typeTitle: string;
  location: string;
  answers: BookingAnswer[];
}

/** Times people booked through the page, newest last. They live in the calendar as normal events. */
export function listBookings(db: DatabaseSync, userId: string): Booking[] {
  ensureTable(db);
  const rows = db
    .prepare(
      `SELECT e.id, e.description, e.start_at, e.end_at, e.location, b.type_id, b.name, b.email, b.note, b.answers, t.title AS type_title
       FROM calendar_events e LEFT JOIN booking_entries b ON b.id = e.id LEFT JOIN booking_types t ON t.id = b.type_id
       WHERE e.user_id = ? AND e.uid LIKE 'booking-%@zinq.local' ORDER BY e.start_at`
    )
    .all(userId) as unknown as Array<{
    id: string;
    description: string;
    start_at: string;
    end_at: string;
    location: string | null;
    type_id: string | null;
    name: string | null;
    email: string | null;
    note: string | null;
    answers: string | null;
    type_title: string | null;
  }>;
  return rows.map((r) => {
    // Bookings made before the entries table only have the event text.
    const who = /by (.+) \(([^()\s]+@[^()\s]+)\)\./.exec(r.description || "");
    const note = /Their note: ([\s\S]*)$/.exec(r.description || "");
    return {
      id: r.id,
      startAt: r.start_at,
      endAt: r.end_at,
      name: r.name ?? who?.[1] ?? "",
      email: r.email ?? who?.[2] ?? "",
      note: r.note ?? note?.[1] ?? "",
      typeId: r.type_id || "",
      typeTitle: r.type_title || "",
      location: r.location || "",
      answers: parseList(r.answers).filter((a): a is BookingAnswer => Boolean(a && typeof (a as BookingAnswer).label === "string")),
    };
  });
}

/** Cancels a booking: the event leaves the calendar. Returns it so the guest can be told. */
export function cancelBooking(db: DatabaseSync, userId: string, id: string, now = new Date()): Booking | null {
  const booking = listBookings(db, userId).find((b) => b.id === id);
  if (!booking) return null;
  const row = findEventRow(db, id);
  if (row?.user_id === userId) removeEvent(db, row);
  db.prepare("UPDATE booking_entries SET cancelled_at = ? WHERE id = ?").run(now.toISOString(), id);
  return booking;
}

/* ---------- Meeting types ---------- */

export const BOOKING_LOCATION_KINDS = ["", "video", "meet", "zoom", "phone", "place", "custom"] as const;
export type BookingLocationKind = (typeof BOOKING_LOCATION_KINDS)[number];
export const BOOKING_MAX_QUESTIONS = 5;
/** When guests can be reminded, in hours before the meeting. */
export const BOOKING_REMINDER_HOURS = [1, 24, 48] as const;

export interface BookingQuestion {
  label: string;
  required: boolean;
}

export interface BookingType {
  id: string;
  slug: string;
  title: string;
  durationMin: number;
  intro: string;
  /** "" none, "video" a video link (made for each booking when left empty), "meet" and "zoom" a new meeting per booking in the person's own account, "phone" we call the guest, "place" an address, "custom" any text. */
  locationKind: BookingLocationKind;
  locationValue: string;
  questions: BookingQuestion[];
  /** Most bookings of this type on one day; 0 = no limit. */
  maxPerDay: number;
  enabled: boolean;
  /** Reminder emails to the guest, in hours before the meeting. */
  reminders: number[];
}

interface TypeRow {
  id: string;
  slug: string;
  title: string;
  duration_min: number | string;
  intro: string;
  location_kind: string;
  location_value: string;
  questions: string;
  max_per_day: number | string;
  enabled: number | string;
  reminders?: string | null;
}

function toType(r: TypeRow): BookingType {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    durationMin: Number(r.duration_min),
    intro: r.intro || "",
    locationKind: ((BOOKING_LOCATION_KINDS as readonly string[]).includes(r.location_kind) ? r.location_kind : "") as BookingLocationKind,
    locationValue: r.location_value || "",
    questions: parseList(r.questions)
      .filter((q): q is BookingQuestion => Boolean(q && typeof (q as BookingQuestion).label === "string"))
      .map((q) => ({ label: q.label, required: Boolean(q.required) })),
    maxPerDay: Number(r.max_per_day || 0),
    enabled: Number(r.enabled) === 1,
    reminders: cleanReminders(parseList(r.reminders ?? "[24]")),
  };
}

/** The person's meeting types in order. A page made before types existed gets one from its own name and length. */
export function listBookingTypes(db: DatabaseSync, userId: string): BookingType[] {
  ensureTable(db);
  const rows = db.prepare("SELECT * FROM booking_types WHERE user_id = ? ORDER BY position, title").all(userId) as unknown as TypeRow[];
  if (rows.length) return rows.map(toType);
  const page = db.prepare("SELECT title, duration_min FROM booking_pages WHERE user_id = ?").get(userId) as
    | { title: string; duration_min: number | string }
    | undefined;
  if (!page) return [];
  db.prepare("INSERT INTO booking_types (id, user_id, slug, title, duration_min, position) VALUES (?, ?, ?, ?, ?, 0)").run(
    crypto.randomUUID(),
    userId,
    typeSlugFrom(page.title, []),
    page.title || "Meeting",
    Number(page.duration_min) || 30
  );
  return listBookingTypes(db, userId);
}

function cleanReminders(list: unknown[]): number[] {
  return [...new Set(list.map(Number))].filter((h) => (BOOKING_REMINDER_HOURS as readonly number[]).includes(h)).sort((a, b) => b - a);
}

function typeSlugFrom(title: string, taken: string[]): string {
  const base =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "meeting";
  const ok = (s: string) => SLUG_RE.test(s) && !taken.includes(s);
  if (ok(base)) return base;
  for (let n = 2; n < 100; n++) if (ok(`${base}-${n}`)) return `${base}-${n}`;
  return `meeting-${crypto.randomBytes(3).toString("hex")}`;
}

export interface BookingTypeInput {
  title: string;
  slug?: string;
  durationMin: number;
  intro?: string;
  locationKind?: string;
  locationValue?: string;
  questions?: Array<{ label: string; required?: boolean }>;
  maxPerDay?: number;
  enabled?: boolean;
  reminders?: number[];
}

/** Adds a meeting type (no id) or changes one. maxTypes comes from the person's plan. */
export function saveBookingType(
  db: DatabaseSync,
  userId: string,
  id: string | null,
  input: BookingTypeInput,
  maxTypes: number
): { ok: true; type: BookingType } | { ok: false; error: string; status: number } {
  ensureTable(db);
  const bad = (error: string, status = 400) => ({ ok: false as const, error, status });
  const page = getBookingPage(db, userId);
  if (!page) return bad("Set up your booking page first.");
  const types = listBookingTypes(db, userId);
  const current = id ? types.find((t) => t.id === id) : undefined;
  if (id && !current) return bad("That meeting type was not found.", 404);
  if (!id && types.length >= maxTypes) {
    return bad(maxTypes <= 3 ? `Your plan has up to ${maxTypes} meeting types. Business and up have more.` : `You can have up to ${maxTypes} meeting types.`, 403);
  }
  const title = input.title.trim().slice(0, 80);
  if (!title) return bad("Give the meeting type a name, like \"Intro call\".");
  if (!(BOOKING_DURATIONS as readonly number[]).includes(input.durationMin)) return bad("Pick a meeting length from the list.");
  if (page.endMin - page.startMin < input.durationMin) return bad("Your booking hours are too short for a meeting this long.");
  const others = types.filter((t) => t.id !== id).map((t) => t.slug);
  const wanted = (input.slug || "").trim().toLowerCase();
  if (wanted && !SLUG_RE.test(wanted)) return bad("Use 3 to 40 lowercase letters, numbers or dashes for the link.");
  if (wanted && others.includes(wanted)) return bad("Another meeting type already uses that link.");
  const slug = wanted || current?.slug || typeSlugFrom(title, others);
  const kind = (input.locationKind || "") as BookingLocationKind;
  if (!(BOOKING_LOCATION_KINDS as readonly string[]).includes(kind)) return bad("Pick where you meet from the list.");
  const locationValue = isMeetingApp(kind) ? "" : (input.locationValue || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
  if (isMeetingApp(kind) && kind !== current?.locationKind && meetingConnection(db, userId, kind) !== "on") {
    return bad(`Connect ${MEETING_APP_NAMES[kind]} first.`);
  }
  if (kind === "video" && locationValue && !/^https:\/\/\S+$/.test(locationValue)) return bad("The video link must start with https://");
  if ((kind === "place" || kind === "custom") && !locationValue) return bad("Say where you meet.");
  const questions = (input.questions || [])
    .map((q) => ({ label: String(q.label || "").replace(/[\r\n]+/g, " ").trim().slice(0, 120), required: Boolean(q.required) }))
    .filter((q) => q.label);
  if (questions.length > BOOKING_MAX_QUESTIONS) return bad(`Ask up to ${BOOKING_MAX_QUESTIONS} questions.`);
  const maxPerDay = input.maxPerDay ?? 0;
  if (!Number.isInteger(maxPerDay) || maxPerDay < 0 || maxPerDay > BOOKING_MAX_PER_DAY) return bad(`The daily limit must be between 0 and ${BOOKING_MAX_PER_DAY}.`);
  const enabled = input.enabled === false ? 0 : 1;
  if (!enabled && types.filter((t) => t.enabled && t.id !== id).length === 0) return bad("Keep at least one meeting type on.");
  const intro = (input.intro || "").replace(/\r/g, "").trim().slice(0, 300);
  const reminders = cleanReminders(input.reminders ?? current?.reminders ?? [24]);
  const values = [slug, title, input.durationMin, intro, kind, locationValue, JSON.stringify(questions), maxPerDay, enabled, JSON.stringify(reminders)];
  const typeId = current?.id || crypto.randomUUID();
  if (current) {
    db.prepare(
      "UPDATE booking_types SET slug = ?, title = ?, duration_min = ?, intro = ?, location_kind = ?, location_value = ?, questions = ?, max_per_day = ?, enabled = ?, reminders = ? WHERE id = ?"
    ).run(...values, typeId);
  } else {
    db.prepare(
      "INSERT INTO booking_types (slug, title, duration_min, intro, location_kind, location_value, questions, max_per_day, enabled, reminders, id, user_id, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(...values, typeId, userId, types.length);
  }
  // The first type's name and length are also the page's.
  const first = listBookingTypes(db, userId)[0];
  if (first?.id === typeId) db.prepare("UPDATE booking_pages SET title = ?, duration_min = ? WHERE user_id = ?").run(title, input.durationMin, userId);
  return { ok: true, type: listBookingTypes(db, userId).find((t) => t.id === typeId)! };
}

/** Removes a meeting type. Bookings already made stay in the calendar. The last one can't go. */
export function deleteBookingType(db: DatabaseSync, userId: string, id: string): { ok: true } | { ok: false; error: string; status: number } {
  const types = listBookingTypes(db, userId);
  if (!types.some((t) => t.id === id)) return { ok: false, error: "That meeting type was not found.", status: 404 };
  if (types.length === 1) return { ok: false, error: "Keep at least one meeting type.", status: 400 };
  db.prepare("DELETE FROM booking_types WHERE id = ? AND user_id = ?").run(id, userId);
  const left = listBookingTypes(db, userId);
  left.forEach((t, i) => db.prepare("UPDATE booking_types SET position = ? WHERE id = ?").run(i, t.id));
  if (!left.some((t) => t.enabled)) db.prepare("UPDATE booking_types SET enabled = 1 WHERE id = ?").run(left[0].id);
  db.prepare("UPDATE booking_pages SET title = ?, duration_min = ? WHERE user_id = ?").run(left[0].title, left[0].durationMin, userId);
  return { ok: true };
}

/** Where the meeting happens, as the guest and the calendar see it. A video meeting with no fixed link gets its own room, and so does one whose Google Meet or Zoom link could not be made. */
export function meetingLocation(type: BookingType | undefined, phone: string): string {
  if (!type) return "";
  if (type.locationKind === "video" || isMeetingApp(type.locationKind)) return type.locationValue || `https://meet.jit.si/zinq-${crypto.randomBytes(9).toString("base64url")}`;
  if (type.locationKind === "phone") return phone ? `Phone call: ${phone}` : "";
  return type.locationValue;
}

/** How many bookings of this type are on a day (in the page's time zone). */
function bookedOnDay(db: DatabaseSync, page: PublicPage, day: Date): number {
  const y = day.getUTCFullYear();
  const m = day.getUTCMonth() + 1;
  const d = day.getUTCDate();
  const from = zonedToUtc(y, m, d, 0, page.timezone).toISOString();
  const to = zonedToUtc(y, m, d, 1440, page.timezone).toISOString();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM booking_entries b JOIN calendar_events e ON e.id = b.id
       WHERE b.user_id = ? AND b.type_id = ? AND b.cancelled_at = '' AND b.start_at >= ? AND b.start_at < ?`
    )
    .get(page.userId, page.type.id, from, to) as { n: number | string } | undefined;
  return Number(row?.n ?? 0);
}

/* ---------- The guest's change-or-cancel link ---------- */

export interface GuestBooking {
  id: string;
  startAt: string;
  endAt: string;
  name: string;
  email: string;
  note: string;
  answers: BookingAnswer[];
  location: string;
  cancelled: boolean;
  /** The page and meeting type, to offer new times; null when the page is off or the type is gone. */
  page: PublicPage | null;
  userId: string;
  ownerName: string;
  ownerEmail: string;
  title: string;
}

export function findBookingByToken(db: DatabaseSync, token: string): GuestBooking | null {
  ensureTable(db);
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const row = db
    .prepare(
      `SELECT b.*, (SELECT COUNT(*) FROM calendar_events e WHERE e.id = b.id) AS live, u.name AS owner_name, u.email AS owner_email,
         p.slug AS page_slug, t.slug AS type_slug, t.title AS type_title
       FROM booking_entries b JOIN users u ON u.id = b.user_id
       LEFT JOIN booking_pages p ON p.user_id = b.user_id LEFT JOIN booking_types t ON t.id = b.type_id
       WHERE b.token = ?`
    )
    .get(token) as
    | {
        id: string;
        user_id: string;
        name: string;
        email: string;
        note: string;
        answers: string;
        location: string;
        start_at: string;
        end_at: string;
        cancelled_at: string;
        live: number | string;
        owner_name: string;
        owner_email: string;
        page_slug: string | null;
        type_slug: string | null;
        type_title: string | null;
      }
    | undefined;
  if (!row) return null;
  const page = row.page_slug && row.type_slug ? findPublicBookingPage(db, row.page_slug, row.type_slug) : null;
  return {
    id: row.id,
    startAt: row.start_at,
    endAt: row.end_at,
    name: row.name,
    email: row.email,
    note: row.note,
    answers: parseList(row.answers) as BookingAnswer[],
    location: row.location,
    cancelled: Boolean(row.cancelled_at) || Number(row.live) === 0,
    page,
    userId: row.user_id,
    ownerName: row.owner_name,
    ownerEmail: row.owner_email,
    title: row.type_title || "Meeting",
  };
}

/** The guest cancels their own booking. */
export function guestCancelBooking(db: DatabaseSync, token: string, now = new Date()): GuestBooking | null {
  const booking = findBookingByToken(db, token);
  if (!booking || booking.cancelled || new Date(booking.startAt).getTime() <= now.getTime()) return null;
  cancelBooking(db, booking.userId, booking.id, now);
  return booking;
}

/** The guest moves their booking to another free time. The link in their email keeps working. */
export function guestMoveBooking(
  db: DatabaseSync,
  token: string,
  startAt: string,
  calendarId: string,
  now = new Date()
): { ok: true; before: GuestBooking; startAt: string; endAt: string; location: string } | { ok: false; error: string; status: number } {
  const booking = findBookingByToken(db, token);
  if (!booking || booking.cancelled) return { ok: false, error: "This booking was cancelled.", status: 404 };
  if (new Date(booking.startAt).getTime() <= now.getTime()) return { ok: false, error: "This meeting has already started.", status: 400 };
  if (!booking.page) return { ok: false, error: "This booking page is no longer taking bookings. Reply to your confirmation email instead.", status: 409 };
  const page = booking.page;
  // Free the old time first, so the guest can move it by a few minutes; put it back if the new time fails.
  db.prepare("UPDATE booking_entries SET token = ? WHERE id = ?").run(`moved-${booking.id}`, booking.id);
  const questions = page.type.questions.map((q) => booking.answers.find((a) => a.label === q.label)?.value || "");
  const phone = /^Phone call: (.+)$/.exec(booking.location)?.[1] || "";
  const oldEvent = db.prepare("SELECT * FROM calendar_events WHERE id = ?").get(booking.id) as Record<string, string | number> | undefined;
  if (oldEvent) removeEvent(db, { id: booking.id, calendar_id: String(oldEvent.calendar_id) });
  // A link made for this booking stays, so the one the guest saved still works.
  const kind = page.type.locationKind;
  const ownLink = ((kind === "video" && !page.type.locationValue) || isMeetingApp(kind)) && booking.location.startsWith("https://");
  const made = meetingOf(db, booking.id);
  const res = bookSlot(
    db,
    page,
    calendarId,
    {
      startAt,
      name: booking.name,
      email: booking.email,
      note: booking.note,
      answers: questions,
      phone,
      keepToken: token,
      keepLocation: ownLink ? booking.location : "",
      ...(ownLink && made.app ? { meeting: { ...made, link: booking.location } } : {}),
    },
    now
  );
  if (!res.ok) {
    if (oldEvent) {
      const cols = Object.keys(oldEvent);
      db.prepare(`INSERT INTO calendar_events (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => oldEvent[c]));
      // Saved once more, so phones and the reminder follow.
      const row = findEventRow(db, booking.id)!;
      saveCalendar(db, { id: row.id, calendarId: row.calendar_id, userId: row.user_id }, calendarOf(row), { now });
    }
    db.prepare("UPDATE booking_entries SET token = ? WHERE id = ?").run(token, booking.id);
    return res;
  }
  db.prepare("UPDATE booking_entries SET cancelled_at = ? WHERE id = ?").run(now.toISOString(), booking.id);
  if (ownLink) void moveMeeting(db, page.userId, made, res.startAt, page.durationMin);
  else void deleteMeeting(db, page.userId, made);
  return { ok: true, before: booking, startAt: res.startAt, endAt: res.endAt, location: res.location };
}

/* ---------- Guest reminders ---------- */

export interface DueReminder {
  entryId: string;
  hours: number;
  token: string;
  userId: string;
  name: string;
  email: string;
  answers: BookingAnswer[];
  note: string;
  location: string;
  startAt: string;
  endAt: string;
  title: string;
  durationMin: number;
}

/**
 * Reminders that are due now: one per booking at a time, the nearest one. A
 * reminder whose time had already passed when the guest booked is skipped,
 * so nobody gets "tomorrow" an hour before. Each one is marked as sent before
 * it is returned, so a reminder never goes out twice.
 */
export function takeDueBookingReminders(db: DatabaseSync, now = new Date(), limit = 50): DueReminder[] {
  ensureTable(db);
  const max = Math.max(...BOOKING_REMINDER_HOURS);
  const rows = db
    .prepare(
      `SELECT b.id, b.token, b.user_id, b.name, b.email, b.note, b.answers, b.location, b.start_at, b.end_at, b.created_at, b.reminded,
         t.reminders, t.title, t.duration_min
       FROM booking_entries b JOIN calendar_events e ON e.id = b.id JOIN booking_types t ON t.id = b.type_id
       WHERE b.cancelled_at = '' AND b.start_at > ? AND b.start_at <= ? ORDER BY b.start_at LIMIT ?`
    )
    .all(now.toISOString(), new Date(now.getTime() + max * 3_600_000).toISOString(), limit * 4) as unknown as Array<{
    id: string;
    token: string;
    user_id: string;
    name: string;
    email: string;
    note: string;
    answers: string;
    location: string;
    start_at: string;
    end_at: string;
    created_at: string;
    reminded: string;
    reminders: string | null;
    title: string;
    duration_min: number | string;
  }>;
  const due: DueReminder[] = [];
  for (const r of rows) {
    if (due.length >= limit) break;
    const start = new Date(r.start_at).getTime();
    const created = new Date(r.created_at).getTime();
    const sent = parseList(r.reminded).map(Number);
    // Nearest first: if both the day-before and hour-before are due, only the hour-before is sent.
    const ready = cleanReminders(parseList(r.reminders ?? "[24]"))
      .filter((h) => !sent.includes(h) && now.getTime() >= start - h * 3_600_000 && created < start - h * 3_600_000)
      .sort((a, b) => a - b);
    if (!ready.length) continue;
    const hours = ready[0];
    // Everything up to this one counts as sent, so a skipped earlier one is never sent late.
    const mark = [...new Set([...sent, ...ready])];
    const res = db.prepare("UPDATE booking_entries SET reminded = ? WHERE id = ? AND reminded = ?").run(JSON.stringify(mark), r.id, r.reminded) as {
      changes?: number | bigint;
    };
    if (res && res.changes !== undefined && Number(res.changes) === 0) continue; // another worker took it
    due.push({
      entryId: r.id,
      hours,
      token: r.token,
      userId: r.user_id,
      name: r.name,
      email: r.email,
      answers: parseList(r.answers) as BookingAnswer[],
      note: r.note,
      location: r.location,
      startAt: r.start_at,
      endAt: r.end_at,
      title: r.title,
      durationMin: Number(r.duration_min),
    });
  }
  return due;
}
