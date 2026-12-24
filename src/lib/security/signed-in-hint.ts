import type { NextResponse } from "next/server";
import { FREE_DOMAINS } from "../free/constants";

/**
 * A plain "someone is signed in" marker the public website can read, shared
 * across zinqmail.com and its webmail host, so the site menu can say "Open
 * inbox" instead of "Sign in". It holds no identity and grants nothing: the
 * real session stays in its own HttpOnly cookie on the webmail host.
 */
export const SIGNED_IN_HINT_COOKIE = "zinq_signed_in";

/** Cookie domain that covers zinqmail.com and app.zinqmail.com, if we're on it. */
function siteCookieDomain(host: string): string | undefined {
  const h = host.split(":")[0].toLowerCase();
  const m = h.match(/(?:^|\.)(zinqmail\.com)$/);
  return m ? `.${m[1]}` : undefined;
}

export function setSignedInHint(res: NextResponse, host: string, secure: boolean, signedIn: boolean) {
  res.cookies.set(SIGNED_IN_HINT_COOKIE, signedIn ? "1" : "", {
    path: "/",
    sameSite: "lax",
    secure,
    maxAge: signedIn ? 60 * 60 * 24 * 14 : 0,
    domain: siteCookieDomain(host),
  });
}

/**
 * The free-address sites (zinq.im, zinqmail.app) are different domain names,
 * so the cookie above can't reach them. Like Google does between google.com
 * and youtube.com, the browser is sent through each of them once at sign-in
 * and sign-out; each stop sets or clears its own copy of the marker and
 * passes the browser on, ending back at the webmail. Only the marker moves:
 * no session, no identity.
 */
const HOP_PATH = "/api/site-hint";
const SITES: readonly string[] = FREE_DOMAINS;

function isOwnWebmailHost(host: string): boolean {
  return /^[a-z0-9.-]{1,200}$/.test(host) && siteCookieDomain(host) !== undefined;
}

/** First stop of the round trip, or null when this host has no other sites to tell. */
export function siteHintStart(host: string, secure: boolean, signedIn: boolean): string | null {
  const h = host.split(":")[0].toLowerCase();
  if (!secure || !isOwnWebmailHost(h) || SITES.length === 0) return null;
  return `https://${SITES[0]}${HOP_PATH}?s=${signedIn ? 1 : 0}&i=0&back=${encodeURIComponent(h)}`;
}

/**
 * Where a stop sends the browser next. Null means the request is not a
 * valid stop (wrong host for its place in the line, or a return address
 * that is not our own webmail), so nothing is set and nobody is redirected.
 */
export function siteHintNext(input: { host: string; index: number; signedIn: boolean; back: string }): string | null {
  const host = input.host.split(":")[0].toLowerCase();
  const back = input.back.toLowerCase();
  if (!Number.isInteger(input.index) || SITES[input.index] !== host) return null;
  if (!isOwnWebmailHost(back)) return null;
  const next = SITES[input.index + 1];
  return next
    ? `https://${next}${HOP_PATH}?s=${input.signedIn ? 1 : 0}&i=${input.index + 1}&back=${encodeURIComponent(back)}`
    : `https://${back}/`;
}
