import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { eventBlocks, newCalendar, uidOf } from "@/lib/calendar/event-ics";
import { parseIcs, setProp, type IcsBlock } from "@/lib/calendar/ics-doc";
import { saveCalendar } from "@/lib/calendar/store";
import { getErrorT } from "@/lib/i18n-errors";

const importSchema = z.object({
  ics: z.string().min(10).max(2_000_000),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = importSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidIcsPayload") }, { status: 400 });
  }

  const file = parseIcs(parsed.data.ics);
  // Changed dates of a repeating event come as extra entries with the same id.
  const groups = new Map<string, IcsBlock>();
  for (const ev of file ? eventBlocks(file) : []) {
    let uid = uidOf(ev);
    if (!uid) {
      uid = `${crypto.randomUUID()}@zinq.local`;
      setProp(ev, "UID", uid);
    }
    const group = groups.get(uid) || { name: "VCALENDAR", props: newCalendar(uid).props, blocks: file!.blocks.filter((b) => b.name === "VTIMEZONE") };
    group.blocks.push(ev);
    groups.set(uid, group);
  }
  if (groups.size === 0) {
    return NextResponse.json({ error: tErr("noCalendarEventsFoundInFile") }, { status: 400 });
  }

  const cal = ensureDefaultCalendar(user.id);
  const db = getDb();
  let imported = 0;
  let skipped = 0;
  for (const [uid, group] of groups) {
    const exists = db
      .prepare("SELECT id FROM calendar_events WHERE user_id = ? AND uid = ?")
      .get(user.id, uid);
    if (exists || !saveCalendar(db, { calendarId: cal.id, userId: user.id }, group)) skipped++;
    else imported++;
  }

  return NextResponse.json({ imported, skipped });
}
