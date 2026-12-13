import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, revokeSession, SESSION_COOKIE } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isHttps } from "@/lib/security/login-flow";
import { ACCOUNTS_COOKIE, parseAccountsCookie, resolveExtraAccounts } from "@/lib/security/account-switch";
import { setSignedInHint, siteHintStart } from "@/lib/security/signed-in-hint";

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (user?.sessionId) {
    revokeSession(user.sessionId, user.id);
  }
  // Signing out of one account moves on to the next one signed in on this browser, if any.
  const others = await resolveExtraAccounts(getDb(), parseAccountsCookie(req.cookies.get(ACCOUNTS_COOKIE)?.value), user?.id || "");
  const next = others[0];
  const reqHost = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const res = NextResponse.json({
    ok: true,
    switchedTo: next ? next.email : null,
    // Fully signed out: the round trip that clears the marker on the other sites.
    siteHintUrl: next ? null : siteHintStart(reqHost, isHttps(req), false),
  });
  const options = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 14, secure: isHttps(req) };
  if (next) {
    res.cookies.set(SESSION_COOKIE, next.token, options);
    res.cookies.set(ACCOUNTS_COOKIE, JSON.stringify(others.slice(1).map((a) => a.token)), options);
  } else {
    res.cookies.delete(SESSION_COOKIE);
    res.cookies.delete(ACCOUNTS_COOKIE);
    setSignedInHint(res, reqHost, isHttps(req), false);
  }
  return res;
}
