import { isHttps } from "@/lib/security/login-flow";
import { logSecurityEvent } from "@/lib/security/events";
import { NextRequest, NextResponse } from "next/server";
import {
  createUserSession,
  SESSION_COOKIE,
  signSessionToken,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { recordAuditEvent } from "@ee/audit";
import { discoverOidcEndpoints, getSsoConfig } from "@ee/sso";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code") || "";
  const stateParam = searchParams.get("state") || "";
  const expectedState = req.cookies.get("zinq_sso_state")?.value || "";

  const [orgId, state] = stateParam.split(":");
  if (!code || !orgId || !state || state !== expectedState) {
    return NextResponse.json({ error: "Invalid SSO callback state" }, { status: 400 });
  }

  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.samlSso) {
    return NextResponse.json({ error: "Enterprise SSO not active" }, { status: 403 });
  }

  const db = getDb();
  const sso = getSsoConfig(db, orgId);
  if (!sso.enabled || sso.provider !== "oidc") {
    return NextResponse.json({ error: "OIDC SSO not enabled" }, { status: 400 });
  }

  try {
    const endpoints = await discoverOidcEndpoints(sso.issuer_url);
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
    const redirectUri = `${appUrl}/api/ee/sso/callback`;

    const tokenRes = await fetch(endpoints.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: sso.client_id,
        client_secret: sso.client_secret,
      }),
    });

    if (!tokenRes.ok) {
      return NextResponse.json({ error: "OIDC token exchange failed" }, { status: 401 });
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token || !endpoints.userinfo_endpoint) {
      return NextResponse.json({ error: "Missing OIDC userinfo endpoint" }, { status: 400 });
    }

    const uiRes = await fetch(endpoints.userinfo_endpoint, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!uiRes.ok) {
      return NextResponse.json({ error: "OIDC userinfo request failed" }, { status: 502 });
    }
    const profile = (await uiRes.json()) as { email?: string };
    const email = (profile.email || "").trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ error: "OIDC profile missing email" }, { status: 400 });
    }

    const user = db
      .prepare(
        "SELECT id, email, role, status FROM users WHERE lower(email) = ? AND org_id = ?"
      )
      .get(email, orgId) as
      | { id: string; email: string; role: string; status: string }
      | undefined;

    if (!user || user.status !== "active") {
      return NextResponse.json(
        { error: "No active mailbox found for that SSO email in this organisation" },
        { status: 403 }
      );
    }

    const ip = getClientIp(req.headers);
    const sessionId = createUserSession(user.id, {
      userAgent: req.headers.get("user-agent") || "OIDC SSO",
      ip,
    });
    const jwt = await signSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      sessionId,
    });

    recordAuditEvent(db, {
      orgId,
      actorId: user.id,
      actorEmail: user.email,
      action: "sso.login",
      target: "oidc",
      ip,
    });
    logSecurityEvent(db, {
      orgId,
      userId: user.id,
      actorEmail: user.email,
      type: "login.success",
      ip,
      userAgent: req.headers.get("user-agent") || "",
      detail: "OIDC SSO sign-in",
    });

    const res = NextResponse.redirect(new URL("/", req.url));
    res.cookies.delete("zinq_sso_state");
    res.cookies.set(SESSION_COOKIE, jwt, {
      httpOnly: true,
      secure: isHttps(req),
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch {
    return NextResponse.json(
      { error: "SSO callback failed" },
      { status: 500 }
    );
  }
}
