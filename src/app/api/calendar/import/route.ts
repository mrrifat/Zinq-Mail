import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { eventToIcs, parseIcsEvents } from "@/lib/dav/ical";

const importSchema = z.object({
  ics: z.string().min(10).max(2_000_000),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = importSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid .ics payload" }, { status: 400 });
  }

  const items = parseIcsEvents(parsed.data.ics);
  if (items.length === 0) {
    return NextResponse.json({ error: "No calendar events found in file" }, { status: 400 });
  }

  const cal = ensureDefaultCalendar(user.id);
  const db = getDb();
  let imported = 0;
  let skipped = 0;

  for (const ev of items) {
    const uid = ev.uid || `${crypto.randomUUID()}@zinq.local`;
    const exists = db
      .prepare("SELECT id FROM calendar_events WHERE user_id = ? AND uid = ?")
      .get(user.id, uid);
    if (exists) {
      skipped++;
      continue;
    }

    const id = crypto.randomUUID();
    const etag = crypto.randomBytes(8).toString("hex");
    const icsRaw = eventToIcs({
      id,
      uid,
      summary: ev.summary,
      description: ev.description,
      location: ev.location,
      start_at: ev.start_at,
      end_at: ev.end_at,
      all_day: ev.all_day ? 1 : 0,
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
      ev.summary.slice(0, 200),
      ev.description.slice(0, 4000),
      ev.location.slice(0, 300),
      ev.start_at,
      ev.end_at,
      ev.all_day ? 1 : 0,
      icsRaw,
      etag
    );
    imported++;
  }

  return NextResponse.json({ imported, skipped });
}
