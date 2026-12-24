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
  BOOKING_LOCATION_KINDS,
  BOOKING_MAX_QUESTIONS,
  getBookingPage,
  listBookingTypes,
  listBookings,
  saveBookingPage,
  slugProblem,
} from "@/lib/calendar/booking";
import { bookingPlanFor } from "@/lib/calendar/booking-plans";
import { sendSystemEmail, webmailUrl } from "@/lib/mail/system-email";
import { getEmailLocaleForAddress, getEmailTranslator } from "@/lib/mail/email-i18n";

export const dynamic = "force-dynamic";

/** The signed-in person's own booking page settings and the times people booked. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please fill in every field." }, { status: 400 });
  const db = getDb();
  // Hiding Zinq Mail is a Business extra; on other plans the choice is not kept.
  const hideBranding = Boolean(parsed.data.hideBranding) && bookingPlanFor(db, user.id).hideZinqBranding;
  const res = saveBookingPage(db, user.id, { ...parsed.data, hideBranding });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true, page: res.page });
}

/** Cancels one booking and tells the person who booked it. */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const db = getDb();
  const page = getBookingPage(db, user.id);
  const booking = id ? cancelBooking(db, user.id, id) : null;
  if (!booking) return NextResponse.json({ error: "That booking was not found." }, { status: 404 });
  if (booking.email && new Date(booking.startAt).getTime() > Date.now()) {
    const guestLocale = getEmailLocaleForAddress(db, booking.email);
    const t = getEmailTranslator(guestLocale);
    const intlLocale = guestLocale === "en" ? "en-GB" : guestLocale === "pt" ? "pt-BR" : guestLocale;
    const tz = page?.timezone || "UTC";
    const when = new Intl.DateTimeFormat(intlLocale, {
      timeZone: tz,
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(booking.startAt));
    const owner = user.name || user.email;
    const title = page?.title || t("booking.defaultMeeting");
    void sendSystemEmail({
      locale: guestLocale,
      to: booking.email,
      subject: t("booking.cancelledSubject", { title, owner }),
      paragraphs: [
        t("booking.cancelledBody", { guestName: booking.name || t("booking.there"), owner }),
        page?.enabled ? t("booking.cancelledReschedule") : t("booking.cancelledReplyOnly"),
      ],
      facts: [
        [t("booking.what"), title],
        [t("booking.when"), when],
      ],
      ...(page?.enabled ? { action: { label: t("booking.pickNewTime"), url: `${webmailUrl()}/book/${page.slug}` } } : {}),
      footnote: t("booking.cancelledFootnote"),
      replyTo: user.email,
      fromName: t("booking.fromVia", { owner }),
    }).catch(() => false);
  }
  return NextResponse.json({ ok: true });
}
