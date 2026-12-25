import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import { getSharedCalendarEvents } from "@/lib/dav/shared-calendars";
import { getProp, writeIcs, type IcsBlock } from "@/lib/calendar/ics-doc";
import { eventBlocks, finishCalendar } from "@/lib/calendar/event-ics";
import { calendarOf, EVENT_COLUMNS, type EventRow } from "@/lib/calendar/store";
import { getErrorT } from "@/lib/i18n-errors";

/** The whole calendar, or one event (?id=), as a file any calendar app can open. */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const id = new URL(req.url).searchParams.get("id") || "";
  let rows = db
    .prepare(`SELECT ${EVENT_COLUMNS} FROM calendar_events WHERE user_id = ?${id ? " AND id = ?" : ""} ORDER BY start_at ASC`)
    .all(...(id ? [user.id, id] : [user.id])) as unknown as EventRow[];
  if (id && !rows.length && canUseCloudFeature(db, user, "shared_calendars").allowed) {
    rows = getSharedCalendarEvents(db, user.id).filter((r) => r.id === id);
  }
  if (id && !rows.length) return NextResponse.json({ error: tErr("eventNotFound") }, { status: 404 });

  const out: IcsBlock = {
    name: "VCALENDAR",
    props: [
      { name: "VERSION", params: "", value: "2.0" },
      { name: "PRODID", params: "", value: "-//Zinq Mail//Calendar//EN" },
    ],
    blocks: [],
  };
  const zones = new Set<string>();
  for (const cal of rows.map(calendarOf)) {
    for (const z of cal.blocks.filter((b) => b.name === "VTIMEZONE")) {
      const name = getProp(z, "TZID")?.value || "";
      if (!zones.has(name)) out.blocks.push(z);
      zones.add(name);
    }
    out.blocks.push(...eventBlocks(cal));
  }
  return new NextResponse(writeIcs(finishCalendar(out)), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${id ? "event" : "zinq-calendar"}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
