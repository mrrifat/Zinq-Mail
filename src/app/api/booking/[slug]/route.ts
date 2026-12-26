import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { bookWithMeeting, findPublicBookingPage, listFreeSlots } from "@/lib/calendar/booking";
import { publicPageInfo } from "@/lib/calendar/booking-public";
import { sendBookedEmails } from "@/lib/calendar/booking-emails";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/**
 * Public booking page. No sign-in: anyone with the link can see which times
 * are free (never what the person's events are) and book one. Callers are
 * limited per network address, and each page takes a capped number of
 * bookings a day. ?type=<name> picks a meeting type; without it, the first.
 */

const NOT_FOUND = () => NextResponse.json({ error: "This booking page isn't available." }, { status: 404 });

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const tErr = await getErrorT();
  const { slug } = await ctx.params;
  if (!checkRateLimit(`booking-view:${getClientIp(req.headers)}`, 60, 60_000).allowed) {
    return NextResponse.json({ error: tErr("tooManyRequestsPleaseWaitA") }, { status: 429 });
  }
  const db = getDb();
  const page = findPublicBookingPage(db, slug, new URL(req.url).searchParams.get("type") || "");
  if (!page) return NOT_FOUND();
  return NextResponse.json({ ...publicPageInfo(db, page), slots: listFreeSlots(db, page) });
}

const schema = z.object({
  type: z.string().max(60).optional(),
  startAt: z.string().min(10).max(40),
  name: z.string().min(1).max(200),
  email: z.string().min(3).max(200),
  note: z.string().max(1000).optional(),
  answers: z.array(z.string().max(1000)).max(10).optional(),
  phone: z.string().max(60).optional(),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const tErr = await getErrorT();
  const { slug } = await ctx.params;
  const ip = getClientIp(req.headers);
  if (!checkRateLimit(`booking-make:${ip}`, 5, 60 * 60_000).allowed) {
    return NextResponse.json({ error: tErr("youVeMadeSeveralBookingsFrom") }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("pleaseEnterYourNameAndEmail") }, { status: 400 });
  const db = getDb();
  const page = findPublicBookingPage(db, slug, parsed.data.type || "");
  if (!page) return NOT_FOUND();
  const calendar = ensureDefaultCalendar(page.userId);
  const res = await bookWithMeeting(db, page, calendar.id, { ...parsed.data, note: parsed.data.note || "" });
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });

  sendBookedEmails(db, {
    userId: page.userId,
    ownerName: page.ownerName,
    ownerEmail: page.ownerEmail,
    timezone: page.timezone,
    title: page.title,
    durationMin: page.durationMin,
    hideBranding: page.hideBranding,
    guestName: parsed.data.name.trim().slice(0, 80),
    guestEmail: parsed.data.email.trim().toLowerCase(),
    note: (parsed.data.note || "").trim().slice(0, 500),
    answers: res.answers,
    location: res.location,
    startAt: res.startAt,
    endAt: res.endAt,
    token: res.token,
    missedApp: res.missedApp,
  });

  return NextResponse.json({ ok: true, startAt: res.startAt, endAt: res.endAt, location: res.location, manage: `/meeting/${res.token}` }, { status: 201 });
}
