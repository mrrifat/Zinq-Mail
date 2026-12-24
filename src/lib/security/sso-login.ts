import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { NextResponse, type NextRequest } from "next/server";
import { recordAuditEvent } from "@ee/audit";
import { getSsoConfig, type SsoConfig } from "@ee/sso";
import { saveSsoRequest, SSO_REQUEST_TTL_MS, takeSsoRequest } from "@ee/sso-requests";
import { createUserSession, SESSION_COOKIE, signSessionToken } from "../auth";
import { customWebmailOrg } from "../custom-webmail";
import { getOrgPlanTools } from "../ee-guard";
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

/** Remembers which OpenID Connect sign-in this browser started. */
export const OIDC_COOKIE = "zinq_sso_state";
/** Set at a company's own address, so only the browser that started there can finish there. */
export const SSO_BACK_COOKIE = "zinq_sso_back";
export const SSO_BACK_PATH = "/api/ee/sso/finish";

/**
 * The organisation's single sign-on settings when its plan includes them and
 * they are turned on. Keeps working after the plan has ended, because people
 * can still read their mail then; only changing the settings needs a plan.
 */
export function activeSso(db: DatabaseSync, orgId: string): SsoConfig | null {
  if (!getOrgPlanTools(orgId).features.samlSso) return null;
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
  return `${isHttps(req) ? "https" : "http"}://${requestHost(req)}`;
}

export function requestHost(req: NextRequest): string {
  return (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host).split(",")[0].trim().toLowerCase();
}

/** Back to the sign-in page, at the address the person started from. */
export function ssoFailed(req: NextRequest, reason: SsoError, back?: SsoBack | null): NextResponse {
  return NextResponse.redirect(`${back ? backUrl(req, back) : ssoAppUrl(req)}/login?sso_error=${reason}`, 303);
}

// Login providers only know our main address, so the whole sign-in runs
// there. Someone who started at their company's own address
// (mail.theircompany.com) is passed back afterwards with a one-time ticket,
// and gets their session there.

export interface SsoBack {
  host: string;
  /** Hash of the cookie the browser got at that address. */
  proof: string;
}

const sha256 = (text: string) => crypto.createHash("sha256").update(text).digest("hex");
const backUrl = (req: NextRequest, back: SsoBack) => `${isHttps(req) ? "https" : "http"}://${back.host}`;

/** Only an address that belongs to this same organisation counts. */
export function ssoBack(db: DatabaseSync, orgId: string, host: string | null, proof: string | null): SsoBack | null {
  if (!host || !proof || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(host) || !/^[0-9a-f]{64}$/.test(proof)) return null;
  return customWebmailOrg(db, host) === orgId ? { host, proof } : null;
}

/** Continues a sign-in at our main address, where the provider's answer will arrive. */
export function moveSsoToApp(db: DatabaseSync, req: NextRequest, orgId: string, domain: string): NextResponse {
  const next = new URL(`${ssoAppUrl(req)}/api/ee/sso/login`);
  next.searchParams.set("domain", domain);
  const host = requestHost(req);
  const secret = crypto.randomBytes(32).toString("hex");
  const back = ssoBack(db, orgId, host, sha256(secret));
  next.searchParams.set("back", back?.host ?? "");
  if (back) next.searchParams.set("proof", back.proof);
  const res = NextResponse.redirect(next, 303);
  if (back) {
    res.cookies.set(SSO_BACK_COOKIE, secret, {
      httpOnly: true,
      secure: isHttps(req),
      sameSite: "lax",
      path: SSO_BACK_PATH,
      maxAge: SSO_REQUEST_TTL_MS / 1000 + 60,
    });
  }
  return res;
}

export function saveSsoBack(db: DatabaseSync, orgId: string, requestId: string, back: SsoBack | null): void {
  if (back) saveSsoRequest(db, orgId, `back:${requestId}`, JSON.stringify(back));
}

export function takeSsoBack(db: DatabaseSync, orgId: string, requestId: string): SsoBack | null {
  const saved = requestId ? takeSsoRequest(db, orgId, `back:${requestId}`) : null;
  return saved ? (JSON.parse(saved) as SsoBack) : null;
}

interface SsoTicket extends SsoBack {
  emails: string[];
  provider: "oidc" | "saml";
}

/** The company vouched for these addresses: sign in here, or at the address the person started from. */
export async function finishSso(
  db: DatabaseSync,
  req: NextRequest,
  orgId: string,
  emails: string[],
  provider: "oidc" | "saml",
  back: SsoBack | null
): Promise<NextResponse> {
  if (!back) return completeSsoLogin(db, req, orgId, emails, provider, ssoAppUrl(req));
  const ticket = crypto.randomBytes(32).toString("hex");
  const value: SsoTicket = { ...back, emails, provider };
  saveSsoRequest(db, orgId, `ticket:${sha256(ticket)}`, JSON.stringify(value), 60_000);
  const next = new URL(`${backUrl(req, back)}${SSO_BACK_PATH}`);
  next.searchParams.set("org", orgId);
  next.searchParams.set("ticket", ticket);
  return NextResponse.redirect(next, 303);
}

/** Signs in at the company's own address with the ticket from the main one. */
export async function redeemSsoTicket(db: DatabaseSync, req: NextRequest): Promise<NextResponse> {
  const orgId = req.nextUrl.searchParams.get("org") || "";
  const ticket = req.nextUrl.searchParams.get("ticket") || "";
  const secret = req.cookies.get(SSO_BACK_COOKIE)?.value || "";
  const host = requestHost(req);
  // Never a redirect to a host that only the request itself vouches for.
  const base = customWebmailOrg(db, host) === orgId ? `${isHttps(req) ? "https" : "http"}://${host}` : ssoAppUrl(req);
  const saved = orgId && ticket ? takeSsoRequest(db, orgId, `ticket:${sha256(ticket)}`) : null;
  const found = saved ? (JSON.parse(saved) as SsoTicket) : null;
  const valid = found && secret && found.host === host && found.proof === sha256(secret) && activeSso(db, orgId)?.provider === found.provider;
  const res = valid
    ? await completeSsoLogin(db, req, orgId, found.emails, found.provider, base)
    : NextResponse.redirect(`${base}/login?sso_error=expired`, 303);
  res.cookies.set(SSO_BACK_COOKIE, "", { path: SSO_BACK_PATH, maxAge: 0 });
  return res;
}

/**
 * Signs someone in after their company vouched for these email addresses.
 * Only a mailbox of that same organisation can match.
 */
async function completeSsoLogin(
  db: DatabaseSync,
  req: NextRequest,
  orgId: string,
  emails: string[],
  provider: "oidc" | "saml",
  base: string
): Promise<NextResponse> {
  const failed = (reason: SsoError) => NextResponse.redirect(`${base}/login?sso_error=${reason}`, 303);
  const { ip, userAgent } = requestMeta(req);
  const find = db.prepare("SELECT id, email, role, status FROM users WHERE lower(email) = ? AND org_id = ?");
  const user = emails
    .map((email) => find.get(email, orgId) as { id: string; email: string; role: string; status: string } | undefined)
    .find((row) => row?.status === "active");
  if (!user) return failed("no_mailbox");

  if (checkOrgIpPolicy(db, orgId, ip)) {
    logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.blocked_ip", ip, userAgent });
    return failed("blocked_ip");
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

  const res = NextResponse.redirect(`${base}/`, 303);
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
