import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { bookSlot, findPublicBookingPage, listFreeSlots } from "@/lib/calendar/booking";
import { googleCalendarUrl } from "@/lib/calendar/booking-links";
import { sendSystemEmail, webmailUrl } from "@/lib/mail/system-email";

export const dynamic = "force-dynamic";

/**
 * Public booking page. No sign-in: anyone with the link can see which times
 * are free (never what the person's events are) and book one. Callers are
 * limited per network address, and each page takes a capped number of
 * bookings a day.
 */

const NOT_FOUND = () => NextResponse.json({ error: "This booking page isn't available." }, { status: 404 });

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!checkRateLimit(`booking-view:${getClientIp(req.headers)}`, 60, 60_000).allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });
  }
  const db = getDb();
  const page = findPublicBookingPage(db, slug);
  if (!page) return NOT_FOUND();
  return NextResponse.json({
    title: page.title,
    ownerName: page.ownerName,
    durationMin: page.durationMin,
    timezone: page.timezone,
    intro: page.intro,
    slug: page.slug,
    slots: listFreeSlots(db, page),
  });
}

const schema = z.object({
  startAt: z.string().min(10).max(40),
  name: z.string().min(1).max(200),
  email: z.string().min(3).max(200),
  note: z.string().max(1000).optional(),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const ip = getClientIp(req.headers);
  if (!checkRateLimit(`booking-make:${ip}`, 5, 60 * 60_000).allowed) {
    return NextResponse.json({ error: "You've made several bookings from here. Please try again in an hour." }, { status: 429 });
  }
  const db = getDb();
  const page = findPublicBookingPage(db, slug);
  if (!page) return NOT_FOUND();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please enter your name and email and pick a time." }, { status: 400 });
  const calendar = ensureDefaultCalendar(page.userId);
  const res = bookSlot(db, page, calendar.id, { ...parsed.data, note: parsed.data.note || "" });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });

  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone: page.timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(res.startAt));
  const guestName = parsed.data.name.trim().slice(0, 80);
  const guestEmail = parsed.data.email.trim().toLowerCase();
  // Best effort: the booking stands even if a notice can't be sent.
  const guestNote = (parsed.data.note || "").trim().slice(0, 500);
  void sendSystemEmail({
    to: page.ownerEmail,
    subject: `New booking: ${page.title} with ${guestName}`,
    paragraphs: [
      `${guestName} booked "${page.title}" through your booking page.`,
      "It is in your calendar now. To cancel or move it, change the event there and reply to this email to let them know.",
    ],
    facts: [
      ["When", when],
      ["Length", `${page.durationMin} minutes`],
      ["Booked by", `${guestName} (${guestEmail})`],
      ...(guestNote ? ([["Their note", guestNote]] as Array<[string, string]>) : []),
    ],
    action: { label: "Open calendar", url: `${webmailUrl()}/calendar` },
    // Replying reaches the person who booked.
    replyTo: guestEmail,
  }).catch(() => false);
  void sendSystemEmail({
    to: guestEmail,
    subject: `Booked: ${page.title} with ${page.ownerName}`,
    paragraphs: [
      `Hi ${guestName}, your time with ${page.ownerName} is booked.`,
      `To change or cancel it, reply to this email. Your reply goes to ${page.ownerName}.`,
    ],
    facts: [
      ["What", page.title],
      ["When", when],
      ["Length", `${page.durationMin} minutes`],
      ["With", `${page.ownerName} (${page.ownerEmail})`],
    ],
    action: {
      label: "Add to Google Calendar",
      url: googleCalendarUrl(`${page.title} with ${page.ownerName}`, res.startAt, res.endAt, `Booked with ${page.ownerEmail}`),
    },
    footnote: "You got this because someone entered this address on a Zinq Mail booking page. If that wasn't you, ignore this email.",
    replyTo: page.ownerEmail,
    fromName: `${page.ownerName} via Zinq Mail`,
  }).catch(() => false);

  return NextResponse.json({ ok: true, startAt: res.startAt, endAt: res.endAt }, { status: 201 });
}
