import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { BOOKING_DURATIONS, BOOKING_MAX_DAYS_AHEAD, bookingBlockedReason, getBookingPage, saveBookingPage } from "@/lib/calendar/booking";

export const dynamic = "force-dynamic";

/** The signed-in person's own booking page settings. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDb();
  const reason = bookingBlockedReason(db, user.id);
  return NextResponse.json({
    allowed: !reason,
    reason,
    page: getBookingPage(db, user.id),
    durations: BOOKING_DURATIONS,
    maxDaysAhead: BOOKING_MAX_DAYS_AHEAD,
  });
}

const schema = z.object({
  enabled: z.boolean(),
  title: z.string().max(200),
  durationMin: z.number().int(),
  weekdays: z.array(z.number().int()).max(7),
  startMin: z.number().int(),
  endMin: z.number().int(),
  timezone: z.string().max(80),
  noticeHours: z.number().int(),
  daysAhead: z.number().int(),
});

export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please fill in every field." }, { status: 400 });
  const res = saveBookingPage(getDb(), user.id, parsed.data);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true, page: res.page });
}
