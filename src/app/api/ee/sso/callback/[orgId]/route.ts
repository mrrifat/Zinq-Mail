import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { activeSso, finishSso, OIDC_COOKIE, ssoAppUrl, ssoFailed, takeSsoBack } from "@/lib/security/sso-login";
import { finishOidcLogin } from "@ee/oidc";

type Context = { params: Promise<{ orgId: string }> };

/** OpenID Connect sends people back here with a one-time code. */
export async function GET(req: NextRequest, { params }: Context) {
  const { orgId } = await params;
  const { searchParams } = req.nextUrl;
  const code = searchParams.get("code") || "";
  const state = searchParams.get("state") || "";
  if (!state || state !== req.cookies.get(OIDC_COOKIE)?.value) return ssoFailed(req, "expired");

  const db = getDb();
  const back = takeSsoBack(db, orgId, state);
  const sso = activeSso(db, orgId);
  let res: NextResponse;
  if (!sso || sso.provider !== "oidc") {
    res = ssoFailed(req, "not_set_up", back);
  } else if (!code) {
    res = ssoFailed(req, "refused", back);
  } else {
    try {
      const email = await finishOidcLogin(db, sso, ssoAppUrl(req), code, state);
      res = await finishSso(db, req, orgId, [email], "oidc", back);
    } catch (err) {
      console.error(`[sso] OIDC sign-in failed for org ${orgId}:`, err instanceof Error ? err.message : err);
      res = ssoFailed(req, "provider", back);
    }
  }
  res.cookies.delete(OIDC_COOKIE);
  return res;
}
