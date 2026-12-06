import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { eventToIcs } from "@/lib/dav/ical";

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

  return NextResponse.json({ calendar: cal, events });
}

const createEventSchema = z.object({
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
    cal.id,
    user.id,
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
  db.prepare("DELETE FROM calendar_events WHERE id = ? AND user_id = ?").run(
    id,
    user.id
  );
  return NextResponse.json({ ok: true });
}
