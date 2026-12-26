import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { dropMeeting, findBookingByToken, guestCancelBooking, guestMoveBooking, listFreeSlots, type GuestBooking } from "@/lib/calendar/booking";
import { publicPageInfo } from "@/lib/calendar/booking-public";
import { sendGuestCancelledEmails, sendMovedEmails, type BookingMailInfo } from "@/lib/calendar/booking-emails";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/**
 * The guest's own link from their confirmation email: see the booking, move
 * it to another free time or cancel it. The secret in the link is the only key.
 */

const NOT_FOUND = () => NextResponse.json({ error: "This booking link isn't valid." }, { status: 404 });

function mailInfo(b: GuestBooking, token: string, over: Partial<BookingMailInfo> = {}): BookingMailInfo {
  return {
    userId: b.userId,
    ownerName: b.ownerName,
    ownerEmail: b.ownerEmail,
    timezone: b.page?.timezone || "UTC",
    title: b.page?.title || b.title,
    durationMin: b.page?.durationMin || Math.round((new Date(b.endAt).getTime() - new Date(b.startAt).getTime()) / 60_000),
    hideBranding: Boolean(b.page?.hideBranding),
    guestName: b.name,
    guestEmail: b.email,
    note: b.note,
    answers: b.answers,
    location: b.location,
    startAt: b.startAt,
    endAt: b.endAt,
    token,
    ...over,
  };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const tErr = await getErrorT();
  const { token } = await ctx.params;
  if (!checkRateLimit(`booking-manage:${getClientIp(req.headers)}`, 60, 60_000).allowed) {
    return NextResponse.json({ error: tErr("tooManyRequestsPleaseWaitA") }, { status: 429 });
  }
  const db = getDb();
  const b = findBookingByToken(db, token);
  if (!b) return NOT_FOUND();
  const future = new Date(b.startAt).getTime() > Date.now();
  return NextResponse.json({
    title: b.page?.title || b.title,
    ownerName: b.ownerName,
    startAt: b.startAt,
    endAt: b.endAt,
    location: b.location,
    cancelled: b.cancelled,
    canChange: !b.cancelled && future,
    page: b.page ? publicPageInfo(db, b.page) : null,
    // Other free times, to move the booking.
    slots: b.page && !b.cancelled && future ? listFreeSlots(db, b.page) : [],
  });
}

const schema = z.union([z.object({ action: z.literal("cancel") }), z.object({ action: z.literal("move"), startAt: z.string().min(10).max(40) })]);

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const tErr = await getErrorT();
  const { token } = await ctx.params;
  if (!checkRateLimit(`booking-change:${getClientIp(req.headers)}`, 10, 60 * 60_000).allowed) {
    return NextResponse.json({ error: tErr("tooManyChangesFromHerePlease") }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("pickANewTimeOrCancel") }, { status: 400 });
  const db = getDb();
  if (parsed.data.action === "cancel") {
    const b = guestCancelBooking(db, token);
    if (!b) return NextResponse.json({ error: tErr("thisBookingCanTBeCancelled") }, { status: 409 });
    dropMeeting(db, b.userId, b.id);
    sendGuestCancelledEmails(db, mailInfo(b, ""));
    return NextResponse.json({ ok: true });
  }
  const current = findBookingByToken(db, token);
  if (!current) return NOT_FOUND();
  const calendar = ensureDefaultCalendar(current.userId);
  const res = guestMoveBooking(db, token, parsed.data.startAt, calendar.id);
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  sendMovedEmails(db, mailInfo(res.before, token, { startAt: res.startAt, endAt: res.endAt, location: res.location }), res.before.startAt);
  return NextResponse.json({ ok: true, startAt: res.startAt, endAt: res.endAt });
}
