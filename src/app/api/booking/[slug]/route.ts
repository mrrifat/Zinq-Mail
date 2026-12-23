import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { companyBrandingFor, companyEmailLogoUrl } from "@/lib/branding";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { bookSlot, findPublicBookingPage, listFreeSlots } from "@/lib/calendar/booking";
import { googleCalendarUrl } from "@/lib/calendar/booking-links";
import { sendSystemEmail, webmailUrl } from "@/lib/mail/system-email";
import { getEmailLocaleForAddress, getEmailTranslator, getUserEmailLocale } from "@/lib/mail/email-i18n";

export const dynamic = "force-dynamic";

/**
 * Public booking page. No sign-in: anyone with the link can see which times
 * are free (never what the person's events are) and book one. Callers are
 * limited per network address, and each page takes a capped number of
 * bookings a day.
 */

function ownerOrgId(db: ReturnType<typeof getDb>, userId: string): string {
  const row = db.prepare("SELECT org_id FROM users WHERE id = ?").get(userId) as { org_id?: string } | undefined;
  return row?.org_id || "";
}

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
    companyBranding: companyBrandingFor(db, ownerOrgId(db, page.userId)),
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

  const ownerLocale = getUserEmailLocale(db, page.userId);
  const tOwner = getEmailTranslator(ownerLocale);
  const ownerIntl = ownerLocale === "en" ? "en-GB" : ownerLocale === "pt" ? "pt-BR" : ownerLocale;
  const whenOwner = new Intl.DateTimeFormat(ownerIntl, {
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
  const guestLocale = getEmailLocaleForAddress(db, guestEmail);
  const tGuest = getEmailTranslator(guestLocale);
  const guestIntl = guestLocale === "en" ? "en-GB" : guestLocale === "pt" ? "pt-BR" : guestLocale;
  const whenGuest = new Intl.DateTimeFormat(guestIntl, {
    timeZone: page.timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(res.startAt));
  // Best effort: the booking stands even if a notice can't be sent.
  const guestNote = (parsed.data.note || "").trim().slice(0, 500);
  void sendSystemEmail({
    locale: ownerLocale,
    to: page.ownerEmail,
    subject: tOwner("booking.newSubject", { title: page.title, guestName }),
    paragraphs: [
      tOwner("booking.newBody", { guestName, title: page.title }),
      tOwner("booking.newNext"),
    ],
    facts: [
      [tOwner("booking.when"), whenOwner],
      [tOwner("booking.length"), tOwner("booking.lengthMinutes", { minutes: page.durationMin })],
      [tOwner("booking.bookedBy"), `${guestName} (${guestEmail})`],
      ...(guestNote ? ([[tOwner("booking.theirNote"), guestNote]] as Array<[string, string]>) : []),
    ],
    action: { label: tOwner("booking.openCalendar"), url: `${webmailUrl()}/calendar` },
    // Replying reaches the person who booked.
    replyTo: guestEmail,
  }).catch(() => false);
  const orgId = ownerOrgId(db, page.userId);
  void sendSystemEmail({
    locale: guestLocale,
    brand: { name: companyBrandingFor(db, orgId)?.name || page.ownerName, logoUrl: companyEmailLogoUrl(db, orgId, webmailUrl()) },
    to: guestEmail,
    subject: tGuest("booking.guestSubject", { title: page.title, owner: page.ownerName }),
    paragraphs: [
      tGuest("booking.guestBody", { guestName, owner: page.ownerName }),
      tGuest("booking.guestNext", { owner: page.ownerName }),
    ],
    facts: [
      [tGuest("booking.what"), page.title],
      [tGuest("booking.when"), whenGuest],
      [tGuest("booking.length"), tGuest("booking.lengthMinutes", { minutes: page.durationMin })],
      [tGuest("booking.with"), `${page.ownerName} (${page.ownerEmail})`],
    ],
    action: {
      label: tGuest("booking.addToGoogle"),
      url: googleCalendarUrl(`${page.title} with ${page.ownerName}`, res.startAt, res.endAt, tGuest("booking.calendarDetails", { email: page.ownerEmail })),
    },
    footnote: tGuest("booking.guestFootnote"),
    replyTo: page.ownerEmail,
    fromName: tGuest("booking.fromVia", { owner: page.ownerName }),
  }).catch(() => false);

  return NextResponse.json({ ok: true, startAt: res.startAt, endAt: res.endAt }, { status: 201 });
}
