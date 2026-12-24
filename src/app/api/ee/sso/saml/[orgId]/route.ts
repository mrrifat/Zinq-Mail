import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isHttps } from "@/lib/security/login-flow";
import { activeSso, finishSso, SAML_COOKIE, ssoAppUrl, ssoFailed, takeSsoBack } from "@/lib/security/sso-login";
import { finishSamlLogin, samlEndpoint, samlInResponseTo, samlMetadata } from "@ee/saml";

const MAX_RESPONSE_CHARS = 400_000;

type Context = { params: Promise<{ orgId: string }> };

/** Our SAML metadata, which most login providers can import from this address. */
export async function GET(req: NextRequest, { params }: Context) {
  const { orgId } = await params;
  return new NextResponse(samlMetadata(ssoAppUrl(req), orgId), {
    headers: { "Content-Type": "application/samlmetadata+xml; charset=utf-8" },
  });
}

/** The company's login posts its answer here. */
export async function POST(req: NextRequest, { params }: Context) {
  const { orgId } = await params;
  const db = getDb();
  const sso = activeSso(db, orgId);
  if (!sso || sso.provider !== "saml") return ssoFailed(req, "not_set_up");

  const form = await req.formData().catch(() => null);
  const samlResponse = form?.get("SAMLResponse");
  if (typeof samlResponse !== "string" || !samlResponse || samlResponse.length > MAX_RESPONSE_CHARS) {
    return ssoFailed(req, "refused");
  }

  const appUrl = ssoAppUrl(req);
  const requestId = req.cookies.get(SAML_COOKIE)?.value || "";
  if (!requestId) {
    // Opened from the company's app list, so there is no request of ours to
    // match. Start a normal sign-in instead; they are already signed in there.
    if (!samlInResponseTo(samlResponse)) {
      const domain = db
        .prepare("SELECT name FROM domains WHERE org_id = ? AND verified = 1 ORDER BY created_at LIMIT 1")
        .get(orgId) as { name: string } | undefined;
      if (domain) {
        return NextResponse.redirect(`${appUrl}/api/ee/sso/login?domain=${encodeURIComponent(domain.name)}`, 303);
      }
    }
    return ssoFailed(req, "expired");
  }

  const back = takeSsoBack(db, orgId, requestId);
  let res: NextResponse;
  try {
    const emails = await finishSamlLogin(db, sso, appUrl, samlResponse, requestId);
    res = await finishSso(db, req, orgId, emails, "saml", back);
  } catch (err) {
    console.error(`[sso] SAML answer refused for org ${orgId}:`, err instanceof Error ? err.message : err);
    res = ssoFailed(req, "refused", back);
  }
  const secure = isHttps(req);
  res.cookies.set(SAML_COOKIE, "", {
    httpOnly: true,
    secure,
    sameSite: secure ? "none" : "lax",
    path: new URL(samlEndpoint(appUrl, orgId)).pathname,
    maxAge: 0,
  });
  return res;
}
