import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { bookingBlockedReason } from "@/lib/calendar/booking";
import {
  connectMeetingApp,
  isMeetingAppOffered,
  matchesMeetingVerifier,
  meetingAppFromPath,
  meetingCallbackPath,
  meetingCookie,
  readMeetingState,
} from "@/lib/calendar/meeting-links";
import { getDb } from "@/lib/db";
import { getErrorT } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** Google or Zoom sends the person back here with a one-time code. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ app: string }> }) {
  const tErr = await getErrorT();
  const app = meetingAppFromPath((await ctx.params).app);
  if (!app) return NextResponse.json({ error: tErr("notFound") }, { status: 404 });
  const back = (result: string) => {
    const res = new NextResponse(null, { status: 303, headers: { Location: `/booking?video=${result}&app=${app}` } });
    res.cookies.set(meetingCookie(app), "", { path: meetingCallbackPath(app), maxAge: 0 });
    return res;
  };
  const params = req.nextUrl.searchParams;
  const state = await readMeetingState(params.get("state") || "");
  if (!state || state.app !== app) return back("expired");

  // Google and Zoom only know our main address. Someone signed in at their
  // company's own address has their session there, so pass the answer on.
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim();
  if (state.returnHost && state.returnHost !== host) {
    return NextResponse.redirect(`https://${state.returnHost}${meetingCallbackPath(app)}${req.nextUrl.search}`, 303);
  }
  const user = await getSessionUser();
  const verifier = req.cookies.get(meetingCookie(app))?.value || "";
  if (!user || user.id !== state.userId || !matchesMeetingVerifier(state.challenge, verifier)) return back("expired");

  const db = getDb();
  if (bookingBlockedReason(db, user.id) || !isMeetingAppOffered(app, user.email)) return back("unavailable");
  const code = params.get("code") || "";
  if (!code) return back(params.get("error") === "access_denied" ? "denied" : "failed");
  try {
    await connectMeetingApp(db, user.id, app, code, verifier, state.redirectUri);
  } catch (e) {
    console.warn(`[Zinq Booking] ${e instanceof Error ? e.message : "could not connect"}`);
    return back("failed");
  }
  return back("connected");
}
