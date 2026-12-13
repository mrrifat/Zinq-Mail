import type { NextResponse } from "next/server";
import { refCookieDomain } from "../cloud/affiliate-config";

/**
 * A plain "someone is signed in" marker the public website can read, shared
 * across zinqmail.com and its webmail host, so the site menu can say "Open
 * inbox" instead of "Sign in". It holds no identity and grants nothing: the
 * real session stays in its own HttpOnly cookie on the webmail host.
 */
export const SIGNED_IN_HINT_COOKIE = "zinq_signed_in";

export function setSignedInHint(res: NextResponse, host: string, secure: boolean, signedIn: boolean) {
  res.cookies.set(SIGNED_IN_HINT_COOKIE, signedIn ? "1" : "", {
    path: "/",
    sameSite: "lax",
    secure,
    maxAge: signedIn ? 60 * 60 * 24 * 14 : 0,
    domain: refCookieDomain(host),
  });
}
