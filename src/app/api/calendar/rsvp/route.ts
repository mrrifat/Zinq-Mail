import { isAttachmentSealed } from "@/lib/crypto/zk";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { eventBlocks, mainBlock, newCalendar, readEvent, recurrenceWall, setGuestStatus, setReminders, uidOf } from "@/lib/calendar/event-ics";
import { parseIcs, type IcsBlock } from "@/lib/calendar/ics-doc";
import { emailAnswer, findEventByUid, invitedAddress, mergeInvite, methodOf } from "@/lib/calendar/invites";
import { occurrenceKey } from "@/lib/calendar/recurrence";
import { calendarOf, deleteFromEvent, findEventRow, removeEvent, saveCalendar, type EventRow } from "@/lib/calendar/store";
import { wallToUtc } from "@/lib/calendar/timezones";
import { getBlobStorage } from "@/lib/storage/blob";
import { getErrorT } from "@/lib/i18n-errors";

let ensured = false;
function ensureRsvpTable() {
  if (ensured) return;
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS calendar_invite_responses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      event_uid TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cal_rsvp_user_uid
      ON calendar_invite_responses(user_id, event_uid);
  `);
  ensured = true;
}

async function loadUserIcsAttachment(attachmentId: string, userId: string) {
  const db = getDb();
  const att = db
    .prepare(
      `SELECT a.id, a.storage_key, a.content_base64, m.message_id_header, m.thread_id
       FROM attachments a
       JOIN messages m ON m.id = a.message_id
       WHERE a.id = ? AND m.user_id = ?`
    )
    .get(attachmentId, userId) as
    | { id: string; storage_key: string; content_base64: string; message_id_header: string; thread_id: string }
    | undefined;

  if (!att) return null;
  // Zero-knowledge mailbox: the invite file is encrypted.
  if (isAttachmentSealed(db, att.id)) return null;

  let buffer: Buffer | null = null;
  if (att.storage_key) buffer = await getBlobStorage().get(att.storage_key);
  if (!buffer && att.content_base64) buffer = Buffer.from(att.content_base64, "base64");
  const cal = buffer && parseIcs(buffer.toString("utf8"));
  const first = cal && eventBlocks(cal)[0];
  return cal && first && uidOf(first) ? { att, cal } : null;
}

/** An answer to one date of a series is kept apart from the answer to the whole series. */
function answerKey(cal: IcsBlock): string {
  const first = mainBlock(cal) || eventBlocks(cal)[0];
  const at = recurrenceWall(first, readEvent(cal)?.tz || "UTC");
  return at === null ? uidOf(first) : `${uidOf(first)}#${occurrenceKey(at)}`;
}

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });

  const attachmentId = new URL(req.url).searchParams.get("attachmentId") || "";
  if (!attachmentId) return NextResponse.json({ error: tErr("attachmentidRequired") }, { status: 400 });
  const loaded = await loadUserIcsAttachment(attachmentId, user.id);
  if (!loaded) return NextResponse.json({ error: tErr("inviteNotFound") }, { status: 404 });
  const ev = readEvent(loaded.cal);
  if (!ev) return NextResponse.json({ error: tErr("invalidCalendarInvite") }, { status: 400 });

  ensureRsvpTable();
  const db = getDb();
  const saved = db
    .prepare("SELECT status FROM calendar_invite_responses WHERE user_id = ? AND event_uid = ?")
    .get(user.id, answerKey(loaded.cal)) as { status: string } | undefined;
  const row = findEventByUid(db, user.id, ev.uid);
  const current = row && readEvent(calendarOf(row));
  const me = invitedAddress(db, user.email, ev.guests);
  const listed = ev.guests.find((g) => g.email === me)?.status;
  // After a new time the old answer no longer counts: the calendar has the latest state.
  const inCalendar = current && !current.changed.length ? current.guests.find((g) => g.email === me)?.status : undefined;
  const status = inCalendar || saved?.status || listed;
  const zone = ev.allDay ? "UTC" : ev.tz;

  return NextResponse.json({
    invite: {
      uid: ev.uid,
      method: methodOf(loaded.cal),
      summary: ev.summary,
      description: ev.description,
      location: ev.location,
      start_at: new Date(wallToUtc(ev.start, zone)).toISOString(),
      end_at: new Date(wallToUtc(ev.end, zone)).toISOString(),
      start_day: new Date(ev.start).toISOString().slice(0, 10),
      timezone: zone,
      all_day: ev.allDay,
      single_date: !mainBlock(loaded.cal),
      rule: ev.rule,
      organizerEmail: ev.organizer?.email || "",
      organizerName: ev.organizer?.name || "",
      guests: ev.guests,
    },
    mine: ev.organizer?.email === user.email.toLowerCase(),
    myStatus: status && status !== "waiting" ? status : null,
    eventId: row?.id || null,
  });
}

const rsvpSchema = z
  .object({
    /** Answer an invitation in an email, or an event already in the calendar. */
    attachmentId: z.string().min(1).optional(),
    eventId: z.string().min(1).optional(),
    status: z.enum(["accepted", "tentative", "declined"]),
    sendReply: z.boolean().default(true),
  })
  .refine((v) => v.attachmentId || v.eventId, "Invalid RSVP request");

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = rsvpSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid RSVP request" }, { status: 400 });
  }
  const { status } = parsed.data;
  const db = getDb();

  let invite: IcsBlock;
  let row: EventRow | undefined;
  let reply: { inReplyTo?: string; threadId?: string } = {};
  if (parsed.data.attachmentId) {
    const loaded = await loadUserIcsAttachment(parsed.data.attachmentId, user.id);
    if (!loaded) return NextResponse.json({ error: tErr("inviteNotFound") }, { status: 404 });
    if (["CANCEL", "REPLY"].includes(methodOf(loaded.cal))) {
      return NextResponse.json({ error: tErr("thisEmailDoesnTAskFor") }, { status: 400 });
    }
    invite = loaded.cal;
    row = findEventByUid(db, user.id, uidOf(eventBlocks(invite)[0]));
    reply = { inReplyTo: loaded.att.message_id_header, threadId: loaded.att.thread_id };
  } else {
    row = findEventRow(db, parsed.data.eventId!);
    if (!row || row.user_id !== user.id) return NextResponse.json({ error: tErr("eventNotFound") }, { status: 404 });
    invite = calendarOf(row);
  }
  const ev = readEvent(invite);
  if (!ev) return NextResponse.json({ error: tErr("invalidCalendarInvite") }, { status: 400 });

  ensureRsvpTable();
  db.prepare(
    `INSERT INTO calendar_invite_responses (id, user_id, event_uid, status, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, event_uid) DO UPDATE SET
       status = excluded.status,
       updated_at = excluded.updated_at`
  ).run(crypto.randomUUID(), user.id, answerKey(invite), status, new Date().toISOString());

  // The organizer's own copy never changes from here.
  const mine = ev.organizer?.email === user.email.toLowerCase();
  if (!mine) {
    const stored = row ? calendarOf(row) : null;
    const old = stored && readEvent(stored);
    const at = mainBlock(invite) ? null : recurrenceWall(eventBlocks(invite)[0], old?.tz || ev.tz);
    if (status === "declined") {
      const left = stored && at !== null && old?.rule ? deleteFromEvent(stored, "this", occurrenceKey(at)).after : null;
      if (row && left) saveCalendar(db, { id: row.id, calendarId: row.calendar_id, userId: user.id }, left);
      else if (row) removeEvent(db, row);
    } else {
      // An older email must not put an old time back into the calendar.
      const stale = old && at === null && old.sequence > ev.sequence;
      const alarms = stored ? (mainBlock(stored) || eventBlocks(stored)[0]).blocks.filter((b) => b.name === "VALARM") : defaultReminder(ev.allDay);
      const cal = stale ? stored! : mergeInvite(stored, invite, alarms);
      const me = invitedAddress(db, user.email, ev.guests);
      for (const b of eventBlocks(cal)) if (me && (at === null || recurrenceWall(b, ev.tz) === at)) setGuestStatus(b, me, status);
      const calendarId = row?.calendar_id || ensureDefaultCalendar(user.id).id;
      saveCalendar(db, { id: row?.id, calendarId, userId: user.id }, cal);
    }
  }

  const replied = parsed.data.sendReply && !mine ? await emailAnswer(db, user, invite, status, reply) : false;
  return NextResponse.json({ ok: true, status, replied });
}

/** An accepted meeting reminds 10 minutes before, like one made here. */
function defaultReminder(allDay: boolean): IcsBlock[] {
  if (allDay) return [];
  const ev = newCalendar("x").blocks[0];
  setReminders(ev, [10]);
  return ev.blocks;
}
