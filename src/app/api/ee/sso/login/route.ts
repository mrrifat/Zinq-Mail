import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isHttps, keepOtherAccounts } from "@/lib/security/login-flow";
import {
  activeSso,
  moveSsoToApp,
  OIDC_COOKIE,
  requestHost,
  SAML_COOKIE,
  saveSsoBack,
  ssoAppUrl,
  ssoBack,
  ssoFailed,
} from "@/lib/security/sso-login";
import { startOidcLogin } from "@ee/oidc";
import { samlEndpoint, startSamlLogin } from "@ee/saml";

/** Sends the browser to the company's login page. */
export async function GET(req: NextRequest) {
  const domainName = (req.nextUrl.searchParams.get("domain") || "").trim().toLowerCase();
  const db = getDb();
  // Only a domain its organisation has proven to own can lead to a login page.
  const domain = domainName
    ? (db.prepare("SELECT org_id FROM domains WHERE name = ? AND verified = 1").get(domainName) as
        | { org_id: string }
        | undefined)
    : undefined;
  const sso = domain ? activeSso(db, domain.org_id) : null;
  if (!sso) return ssoFailed(req, "not_set_up");

  const appUrl = ssoAppUrl(req);
  const params = req.nextUrl.searchParams;
  // The provider's answer comes to our main address, and so must the cookie
  // that proves this browser started. "back" is set once we moved there.
  if (!params.has("back") && requestHost(req) !== new URL(appUrl).host) {
    return moveSsoToApp(db, req, sso.org_id, domainName);
  }
  const back = ssoBack(db, sso.org_id, params.get("back"), params.get("proof"));
  const secure = isHttps(req);
  try {
    let res: NextResponse;
    if (sso.provider === "saml") {
      const { url, requestId } = await startSamlLogin(db, sso, appUrl);
      saveSsoBack(db, sso.org_id, requestId, back);
      res = NextResponse.redirect(url, 303);
      res.cookies.set(SAML_COOKIE, requestId, {
        httpOnly: true,
        secure,
        // The answer is posted from the company's site, and browsers only
        // send this kind of cookie along with that.
        sameSite: secure ? "none" : "lax",
        path: new URL(samlEndpoint(appUrl, sso.org_id)).pathname,
        maxAge: 600,
      });
    } else {
      const { url, state } = await startOidcLogin(db, sso, appUrl);
      saveSsoBack(db, sso.org_id, state, back);
      res = NextResponse.redirect(url, 303);
      res.cookies.set(OIDC_COOKIE, state, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 600,
      });
    }
    // Remember the account that is open now: its cookie doesn't come along
    // when the company's site posts the answer.
    await keepOtherAccounts(db, req, res, "");
    return res;
  } catch (err) {
    console.error(`[sso] could not start for org ${sso.org_id}:`, err instanceof Error ? err.message : err);
    return ssoFailed(req, "provider", back);
  }
}
