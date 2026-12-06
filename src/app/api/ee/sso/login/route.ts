import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { discoverOidcEndpoints, getSsoConfig } from "@ee/sso";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const domainName = (searchParams.get("domain") || "").trim().toLowerCase();
  if (!domainName) {
    return NextResponse.json({ error: "Missing domain" }, { status: 400 });
  }

  const db = getDb();
  const domain = db
    .prepare("SELECT org_id FROM domains WHERE name = ?")
    .get(domainName) as { org_id: string } | undefined;

  if (!domain) {
    return NextResponse.json({ error: "Domain not found" }, { status: 404 });
  }

  const status = getOrgEnterpriseStatus(domain.org_id);
  if (!status.active || !status.features.samlSso) {
    return NextResponse.json(
      { error: "Enterprise SSO is not active for this domain" },
      { status: 403 }
    );
  }

  const sso = getSsoConfig(db, domain.org_id);
  if (!sso.enabled) {
    return NextResponse.json(
      { error: "SSO is not enabled for this organisation" },
      { status: 400 }
    );
  }

  if (sso.provider === "saml") {
    if (!sso.sso_login_url) {
      return NextResponse.json({ error: "Missing SAML login URL" }, { status: 400 });
    }
    return NextResponse.redirect(sso.sso_login_url);
  }

  try {
    const endpoints = await discoverOidcEndpoints(sso.issuer_url);
    const state = crypto.randomBytes(16).toString("hex");
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
    const redirectUri = `${appUrl}/api/ee/sso/callback`;

    const authUrl = new URL(endpoints.authorization_endpoint);
    authUrl.searchParams.set("client_id", sso.client_id);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", `${domain.org_id}:${state}`);

    const res = NextResponse.redirect(authUrl.toString());
    res.cookies.set("zinq_sso_state", state, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "OIDC discovery error" },
      { status: 502 }
    );
  }
}
