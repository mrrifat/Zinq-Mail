import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { bookingBlockedReason } from "@/lib/calendar/booking";
import {
  disconnectMeetingApp,
  isMeetingAppOffered,
  meetingAppFromPath,
  meetingCallbackPath,
  meetingCookie,
  meetingRedirectUri,
  startMeetingSignIn,
} from "@/lib/calendar/meeting-links";
import { customWebmailOrg } from "@/lib/custom-webmail";
import { getDb } from "@/lib/db";
import { isHttps } from "@/lib/security/login-flow";
import { getErrorT } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ app: string }> };

/** Sends the signed-in person to Google or Zoom to connect their account. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const tErr = await getErrorT();
  const app = meetingAppFromPath((await ctx.params).app);
  if (!app) return NextResponse.json({ error: tErr("notFound") }, { status: 404 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  if (bookingBlockedReason(db, user.id) || !isMeetingAppOffered(app, user.email)) {
    return new NextResponse(null, { status: 303, headers: { Location: `/booking?video=unavailable&app=${app}` } });
  }
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host).split(",")[0].trim();
  const secure = isHttps(req);
  const { url, verifier } = await startMeetingSignIn({
    userId: user.id,
    app,
    returnHost: customWebmailOrg(db, host) === user.org_id ? host : "",
    redirectUri: meetingRedirectUri(app, `${secure ? "https" : "http"}://${host}`),
  });
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(meetingCookie(app), verifier, { httpOnly: true, secure, sameSite: "lax", path: meetingCallbackPath(app), maxAge: 15 * 60 });
  return res;
}

/** Disconnects the account. Links already sent keep working. */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const tErr = await getErrorT();
  const app = meetingAppFromPath((await ctx.params).app);
  if (!app) return NextResponse.json({ error: tErr("notFound") }, { status: 404 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  await disconnectMeetingApp(getDb(), user.id, app);
  return NextResponse.json({ ok: true });
}
