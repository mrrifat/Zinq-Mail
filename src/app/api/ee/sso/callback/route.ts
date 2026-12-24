import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { activeSso, completeSsoLogin, ssoAppUrl, ssoFailed } from "@/lib/security/sso-login";
import { discoverOidcEndpoints } from "@ee/sso";

/** OpenID Connect sends people back here with a one-time code. */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const code = searchParams.get("code") || "";
  const expectedState = req.cookies.get("zinq_sso_state")?.value || "";
  const [orgId, state] = (searchParams.get("state") || "").split(":");
  if (!orgId || !state || state !== expectedState) return ssoFailed(req, "expired");
  if (!code) return ssoFailed(req, "refused");

  const db = getDb();
  const sso = activeSso(db, orgId);
  if (!sso || sso.provider !== "oidc") return ssoFailed(req, "not_set_up");

  let email = "";
  try {
    const endpoints = await discoverOidcEndpoints(sso.issuer_url);
    const tokenRes = await fetch(endpoints.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: `${ssoAppUrl(req)}/api/ee/sso/callback`,
        client_id: sso.client_id,
        client_secret: sso.client_secret,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token exchange failed (${tokenRes.status})`);
    const { access_token: accessToken } = (await tokenRes.json()) as { access_token?: string };
    if (!accessToken || !endpoints.userinfo_endpoint) throw new Error("no userinfo endpoint");

    const infoRes = await fetch(endpoints.userinfo_endpoint, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoRes.ok) throw new Error(`userinfo failed (${infoRes.status})`);
    const profile = (await infoRes.json()) as { email?: string; email_verified?: boolean | string };
    // Some providers let people type any email address. Only accept one the provider doesn't doubt.
    if (String(profile.email_verified) === "false") throw new Error("email address not verified by the provider");
    email = (profile.email || "").trim().toLowerCase();
    if (!email) throw new Error("no email address in the profile");
  } catch (err) {
    console.error(`[sso] OIDC sign-in failed for org ${orgId}:`, err instanceof Error ? err.message : err);
    return ssoFailed(req, "provider");
  }

  const res = await completeSsoLogin(db, req, orgId, [email], "oidc");
  res.cookies.delete("zinq_sso_state");
  return res;
}
