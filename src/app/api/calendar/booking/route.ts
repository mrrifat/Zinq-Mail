import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  BOOKING_BUFFERS,
  BOOKING_DURATIONS,
  BOOKING_MAX_DAYS_AHEAD,
  bookingBlockedReason,
  cancelBooking,
  dropMeeting,
  BOOKING_LOCATION_KINDS,
  BOOKING_MAX_QUESTIONS,
  getBookingPage,
  listBookingTypes,
  listBookings,
  saveBookingPage,
  slugProblem,
} from "@/lib/calendar/booking";
import { listMeetingApps } from "@/lib/calendar/meeting-links";
import { bookingPlanFor } from "@/lib/calendar/booking-plans";
import { webmailUrl } from "@/lib/mail/system-email";
import { sendOwnerCancelledEmail } from "@/lib/calendar/booking-emails";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** The signed-in person's own booking page settings and the times people booked. */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  // ?check=name: is this link name free to claim?
  const check = new URL(req.url).searchParams.get("check");
  if (check !== null) {
    const name = check.trim().toLowerCase();
    const mine = getBookingPage(db, user.id)?.slug === name;
    const problem = mine ? "" : slugProblem(db, user.id, name);
    return NextResponse.json({ available: !problem, problem });
  }
  const reason = bookingBlockedReason(db, user.id);
  return NextResponse.json({
    allowed: !reason,
    reason,
    page: getBookingPage(db, user.id),
    types: listBookingTypes(db, user.id),
    plan: bookingPlanFor(db, user.id),
    bookings: listBookings(db, user.id),
    meetingApps: listMeetingApps(db, user.id, user.email),
    locationKinds: BOOKING_LOCATION_KINDS,
    maxQuestions: BOOKING_MAX_QUESTIONS,
    durations: BOOKING_DURATIONS,
    buffers: BOOKING_BUFFERS,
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
  slug: z.string().max(60).optional(),
  intro: z.string().max(1000).optional(),
  bufferMin: z.number().int().optional(),
  daysOff: z.array(z.string().max(10)).max(400).optional(),
  hideBranding: z.boolean().optional(),
});

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("pleaseFillInEveryField") }, { status: 400 });
  const db = getDb();
  // Hiding Zinq Mail is a Business extra; on other plans the choice is not kept.
  const hideBranding = Boolean(parsed.data.hideBranding) && bookingPlanFor(db, user.id).hideZinqBranding;
  const res = saveBookingPage(db, user.id, { ...parsed.data, hideBranding });
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  return NextResponse.json({ ok: true, page: res.page });
}

/** Cancels one booking and tells the person who booked it. */
export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const db = getDb();
  const page = getBookingPage(db, user.id);
  const booking = id ? cancelBooking(db, user.id, id) : null;
  if (!booking) return NextResponse.json({ error: tErr("thatBookingWasNotFound") }, { status: 404 });
  dropMeeting(db, user.id, booking.id);
  if (booking.email && new Date(booking.startAt).getTime() > Date.now()) {
    const owner = db.prepare("SELECT name, email FROM users WHERE id = ?").get(user.id) as { name: string; email: string } | undefined;
    sendOwnerCancelledEmail(db, {
      userId: user.id,
      ownerName: owner?.name || user.email,
      ownerEmail: owner?.email || user.email,
      timezone: page?.timezone || "UTC",
      title: booking.typeTitle || page?.title || "",
      durationMin: Math.round((new Date(booking.endAt).getTime() - new Date(booking.startAt).getTime()) / 60_000),
      hideBranding: Boolean(page?.hideBranding),
      guestName: booking.name,
      guestEmail: booking.email,
      note: "",
      answers: [],
      location: booking.location,
      startAt: booking.startAt,
      endAt: booking.endAt,
      token: "",
    }, page?.enabled ? `${webmailUrl()}/book/${page.slug}` : "");
  }
  return NextResponse.json({ ok: true });
}
