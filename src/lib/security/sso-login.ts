import type { DatabaseSync } from "node:sqlite";
import { NextResponse, type NextRequest } from "next/server";
import { recordAuditEvent } from "@ee/audit";
import { getSsoConfig, type SsoConfig } from "@ee/sso";
import { createUserSession, SESSION_COOKIE, signSessionToken } from "../auth";
import { getOrgEnterpriseStatus } from "../ee-guard";
import { normalizeRole } from "../roles";
import { logSecurityEvent } from "./events";
import { maybeSendLoginAlert } from "./login-alerts";
import { isHttps, keepOtherAccounts, requestMeta } from "./login-flow";
import { checkOrgIpPolicy } from "./org-policy";

export const SSO_REQUIRED_MESSAGE = "Your company asks everyone to sign in with its own login.";

/** Remembers which SAML request this browser started. */
export const SAML_COOKIE = "zinq_saml_request";

/** Reasons shown on the sign-in page (texts in AuthView). */
export type SsoError =
  | "not_set_up"
  | "provider"
  | "expired"
  | "refused"
  | "no_mailbox"
  | "blocked_ip";

/** The organisation's single sign-on settings when its plan includes them and they are turned on. */
export function activeSso(db: DatabaseSync, orgId: string): SsoConfig | null {
  const ee = getOrgEnterpriseStatus(orgId);
  if (!ee.active || !ee.features.samlSso) return null;
  const sso = getSsoConfig(db, orgId);
  return sso.enabled ? sso : null;
}

/**
 * True when this person may only come in through the company login. Owners
 * keep their password and passkey, so a broken setup can always be repaired.
 */
export function mustUseSso(db: DatabaseSync, orgId: string, role: string): boolean {
  if (normalizeRole(role) === "owner") return false;
  return Boolean(activeSso(db, orgId)?.enforce_sso);
}

/** The app's public address. Login providers only accept the exact one they were given. */
export function ssoAppUrl(req: NextRequest): string {
  const fixed = process.env.ZINQ_WEBMAIL_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (fixed) return fixed.replace(/\/+$/, "");
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host).split(",")[0].trim();
  return `${isHttps(req) ? "https" : "http"}://${host}`;
}

export function ssoFailed(req: NextRequest, reason: SsoError): NextResponse {
  return NextResponse.redirect(`${ssoAppUrl(req)}/login?sso_error=${reason}`, 303);
}

/**
 * Signs someone in after their company vouched for these email addresses.
 * Only a mailbox of that same organisation can match.
 */
export async function completeSsoLogin(
  db: DatabaseSync,
  req: NextRequest,
  orgId: string,
  emails: string[],
  provider: "oidc" | "saml"
): Promise<NextResponse> {
  const { ip, userAgent } = requestMeta(req);
  const find = db.prepare("SELECT id, email, role, status FROM users WHERE lower(email) = ? AND org_id = ?");
  const user = emails
    .map((email) => find.get(email, orgId) as { id: string; email: string; role: string; status: string } | undefined)
    .find((row) => row?.status === "active");
  if (!user) return ssoFailed(req, "no_mailbox");

  if (checkOrgIpPolicy(db, orgId, ip)) {
    logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.blocked_ip", ip, userAgent });
    return ssoFailed(req, "blocked_ip");
  }

  const sessionId = createUserSession(user.id, { userAgent, ip });
  const token = await signSessionToken({ userId: user.id, email: user.email, role: user.role, sessionId });
  recordAuditEvent(db, { orgId, actorId: user.id, actorEmail: user.email, action: "sso.login", target: provider, ip });
  logSecurityEvent(db, {
    orgId,
    userId: user.id,
    actorEmail: user.email,
    type: "login.success",
    ip,
    userAgent,
    detail: `${provider === "saml" ? "SAML" : "OIDC"} single sign-on`,
  });
  await maybeSendLoginAlert(db, { id: user.id, email: user.email, org_id: orgId }, sessionId, { ip, userAgent });

  const res = NextResponse.redirect(`${ssoAppUrl(req)}/`, 303);
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isHttps(req),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  await keepOtherAccounts(db, req, res, user.id);
  return res;
}
