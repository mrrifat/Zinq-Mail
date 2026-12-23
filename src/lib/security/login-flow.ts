import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { createUserSession, getJwtSecret, SESSION_COOKIE, signSessionToken } from "../auth";
import { getClientIp } from "../rate-limit";
import { recordEeAuditIfActive } from "../ee-guard";
import { logSecurityEvent, type SecurityEventType } from "./events";
import { maybeSendLoginAlert } from "./login-alerts";
import { ACCOUNTS_COOKIE, nextAccountsCookie, parseAccountsCookie } from "./account-switch";

/** What every sign-in path (password, 2FA setup, passkey) needs about the user. */
export interface LoginUser {
  id: string;
  email: string;
  name: string;
  org_id: string;
  role: string;
  avatar_color: string;
}

export function requestMeta(req: NextRequest) {
  return { ip: getClientIp(req.headers), userAgent: req.headers.get("user-agent") || "" };
}

/** Creates the session, sets the cookie, logs the sign-in and sends a new-device alert if needed. */
export async function completeLogin(
  db: DatabaseSync,
  req: NextRequest,
  user: LoginUser,
  how: SecurityEventType = "login.success",
  extra: Record<string, unknown> = {}
): Promise<NextResponse> {
  const { ip, userAgent } = requestMeta(req);
  const sessionId = createUserSession(user.id, { userAgent, ip });
  const token = await signSessionToken({ userId: user.id, email: user.email, role: user.role, sessionId });
  const orgId = user.org_id || "org-default";

  recordEeAuditIfActive(orgId, { actorId: user.id, actorEmail: user.email, action: "auth.login", target: user.email, ip });
  logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: how, ip, userAgent });
  await maybeSendLoginAlert(db, { id: user.id, email: user.email, org_id: orgId }, sessionId, { ip, userAgent });

  const res = NextResponse.json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role, avatar_color: user.avatar_color },
    ...extra,
  });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
    secure: isHttps(req),
  });
  await keepOtherAccounts(db, req, res, user.id);
  return res;
}

/**
 * Signing in or signing up while another account is open keeps that one (and
 * any others on this browser) for switching. Call it wherever a response
 * replaces the session cookie with a different account's.
 */
export async function keepOtherAccounts(
  db: DatabaseSync,
  req: NextRequest,
  res: NextResponse,
  newUserId: string
): Promise<void> {
  const previous = req.cookies.get(SESSION_COOKIE)?.value;
  const others = parseAccountsCookie(req.cookies.get(ACCOUNTS_COOKIE)?.value);
  if (previous || others.length) {
    res.cookies.set(ACCOUNTS_COOKIE, await nextAccountsCookie(db, others, previous, newUserId), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
      secure: isHttps(req),
    });
  }
}

export function isHttps(req: NextRequest): boolean {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return (proto || req.nextUrl.protocol.replace(":", "")) === "https";
}

// Short-lived signed tokens for multi-step sign-in (2FA enrolment, passkeys).
function tokenSecret(): Uint8Array {
  // Separate key from the session JWT key, so a flow token can never pass as a session.
  return new Uint8Array(createHash("sha256").update("zinq-login-flow:").update(getJwtSecret()).digest());
}

export async function signFlowToken(purpose: string, data: Record<string, string>, ttlSeconds = 600): Promise<string> {
  return new SignJWT({ ...data, purpose })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(tokenSecret());
}

export async function verifyFlowToken(token: string, purpose: string): Promise<Record<string, string> | null> {
  try {
    const { payload } = await jwtVerify(token, tokenSecret());
    if (payload.purpose !== purpose) return null;
    return payload as unknown as Record<string, string>;
  } catch {
    return null;
  }
}
