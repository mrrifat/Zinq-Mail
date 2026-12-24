import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isHttps, keepOtherAccounts } from "@/lib/security/login-flow";
import { activeSso, SAML_COOKIE, ssoAppUrl, ssoFailed } from "@/lib/security/sso-login";
import { samlEndpoint, startSamlLogin } from "@ee/saml";
import { discoverOidcEndpoints } from "@ee/sso";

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
  const secure = isHttps(req);
  try {
    let res: NextResponse;
    if (sso.provider === "saml") {
      const { url, requestId } = await startSamlLogin(db, sso, appUrl);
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
      const endpoints = await discoverOidcEndpoints(sso.issuer_url);
      const state = crypto.randomBytes(16).toString("hex");
      const authUrl = new URL(endpoints.authorization_endpoint);
      authUrl.searchParams.set("client_id", sso.client_id);
      authUrl.searchParams.set("redirect_uri", `${appUrl}/api/ee/sso/callback`);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", "openid email profile");
      authUrl.searchParams.set("state", `${sso.org_id}:${state}`);
      res = NextResponse.redirect(authUrl.toString(), 303);
      res.cookies.set("zinq_sso_state", state, {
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
    return ssoFailed(req, "provider");
  }
}
