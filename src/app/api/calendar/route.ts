import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { eventToIcs } from "@/lib/dav/ical";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import {
  canWriteCalendar,
  getSharedCalendarEvents,
  listSharedCalendarsForUser,
} from "@/lib/dav/shared-calendars";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cal = ensureDefaultCalendar(user.id);
  const db = getDb();
  const events = db
    .prepare(
      `SELECT id, calendar_id, uid, summary, description, location, start_at, end_at, all_day
       FROM calendar_events
       WHERE user_id = ?
       ORDER BY start_at ASC`
    )
    .all(user.id);

  const sharedGate = canUseCloudFeature(db, user, "shared_calendars");
  const sharedCalendars = sharedGate.allowed
    ? listSharedCalendarsForUser(db, user.id)
    : [];
  const sharedEvents = sharedGate.allowed
    ? getSharedCalendarEvents(db, user.id)
    : [];

  return NextResponse.json({
    calendar: cal,
    events,
    sharedAllowed: sharedGate.allowed,
    sharedCalendars,
    sharedEvents,
  });
}

const createEventSchema = z.object({
  calendarId: z.string().optional(),
  summary: z.string().min(1).max(200),
  description: z.string().max(4000).default(""),
  location: z.string().max(300).default(""),
  startAt: z.string().min(4),
  endAt: z.string().min(4),
  allDay: z.boolean().default(false),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid event" },
      { status: 400 }
    );
  }

  const cal = ensureDefaultCalendar(user.id);
  const db = getDb();
  let targetCalendarId = cal.id;
  let targetUserId = user.id;

  if (parsed.data.calendarId && parsed.data.calendarId !== cal.id) {
    const sharedGate = canUseCloudFeature(db, user, "shared_calendars");
    if (!sharedGate.allowed) {
      return NextResponse.json(
        { error: sharedGate.reason, upgradeRequired: true },
        { status: 403 }
      );
    }
    const writeCheck = canWriteCalendar(db, user.id, parsed.data.calendarId);
    if (!writeCheck.allowed || !writeCheck.ownerUserId) {
      return NextResponse.json(
        { error: "You do not have write access to this calendar" },
        { status: 403 }
      );
    }
    targetCalendarId = parsed.data.calendarId;
    targetUserId = writeCheck.ownerUserId;
  }

  const id = crypto.randomUUID();
  const uid = `${id}@zinq.local`;
  const etag = crypto.randomBytes(8).toString("hex");
  const startIso = new Date(parsed.data.startAt).toISOString();
  const endIso = new Date(parsed.data.endAt).toISOString();
  const icsRaw = eventToIcs({
    id,
    uid,
    summary: parsed.data.summary,
    description: parsed.data.description,
    location: parsed.data.location,
    start_at: startIso,
    end_at: endIso,
    all_day: parsed.data.allDay ? 1 : 0,
  });

  db.prepare(
    `INSERT INTO calendar_events (
      id, calendar_id, user_id, uid, summary, description, location, start_at, end_at, all_day, ics_raw, etag
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    targetCalendarId,
    targetUserId,
    uid,
    parsed.data.summary.trim(),
    parsed.data.description.trim(),
    parsed.data.location.trim(),
    startIso,
    endIso,
    parsed.data.allDay ? 1 : 0,
    icsRaw,
    etag
  );

  const event = db.prepare("SELECT * FROM calendar_events WHERE id = ?").get(id);
  return NextResponse.json({ event }, { status: 201 });
}

const updateEventSchema = z.object({
  id: z.string().min(1),
  summary: z.string().min(1).max(200),
  description: z.string().max(4000).default(""),
  location: z.string().max(300).default(""),
  startAt: z.string().min(4),
  endAt: z.string().min(4),
  allDay: z.boolean().default(false),
});

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = updateEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid event" },
      { status: 400 }
    );
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id, calendar_id, user_id, uid FROM calendar_events WHERE id = ?")
    .get(parsed.data.id) as
    | { id: string; calendar_id: string; user_id: string; uid: string }
    | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  if (existing.user_id !== user.id) {
    const sharedGate = canUseCloudFeature(db, user, "shared_calendars");
    const writeCheck = sharedGate.allowed
      ? canWriteCalendar(db, user.id, existing.calendar_id)
      : { allowed: false };
    if (!writeCheck.allowed) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const startIso = new Date(parsed.data.startAt).toISOString();
  const endIso = new Date(parsed.data.endAt).toISOString();
  const etag = crypto.randomBytes(8).toString("hex");
  const icsRaw = eventToIcs({
    id: existing.id,
    uid: existing.uid,
    summary: parsed.data.summary,
    description: parsed.data.description,
    location: parsed.data.location,
    start_at: startIso,
    end_at: endIso,
    all_day: parsed.data.allDay ? 1 : 0,
  });

  db.prepare(
    `UPDATE calendar_events
     SET summary = ?, description = ?, location = ?, start_at = ?, end_at = ?, all_day = ?, ics_raw = ?, etag = ?
     WHERE id = ?`
  ).run(
    parsed.data.summary.trim(),
    parsed.data.description.trim(),
    parsed.data.location.trim(),
    startIso,
    endIso,
    parsed.data.allDay ? 1 : 0,
    icsRaw,
    etag,
    existing.id
  );

  const event = db.prepare("SELECT * FROM calendar_events WHERE id = ?").get(existing.id);
  return NextResponse.json({ event });
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id, calendar_id, user_id FROM calendar_events WHERE id = ?")
    .get(id) as { id: string; calendar_id: string; user_id: string } | undefined;

  if (!existing) {
    return NextResponse.json({ ok: true });
  }

  if (existing.user_id !== user.id) {
    const sharedGate = canUseCloudFeature(db, user, "shared_calendars");
    const writeCheck = sharedGate.allowed
      ? canWriteCalendar(db, user.id, existing.calendar_id)
      : { allowed: false };
    if (!writeCheck.allowed) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  db.prepare("DELETE FROM calendar_events WHERE id = ?").run(id);
  return NextResponse.json({ ok: true });
}
