import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { buildTotpUri, generateTotpSecret, verifyTotpCode } from "@/lib/totp";
import { logSecurityEvent } from "@/lib/security/events";
import { generateRecoveryCodes } from "@/lib/security/recovery-codes";
import { completeLogin, signFlowToken, verifyFlowToken } from "@/lib/security/login-flow";
import { checkOrgIpPolicy } from "@/lib/security/org-policy";
import { getErrorT } from "@/lib/i18n-errors";

/**
 * Two-factor setup during sign-in, for users whose organisation requires 2FA
 * but who haven't turned it on yet. Step 1 (POST) returns a new secret;
 * step 2 (PUT) checks a code from the app, turns 2FA on and signs in.
 */

type Row = {
  id: string;
  email: string;
  name: string;
  org_id: string;
  role: string;
  status: string;
  avatar_color: string;
  totp_enabled: number;
};

function loadUser(userId: string): Row | undefined {
  return getDb()
    .prepare("SELECT id, email, name, org_id, role, status, avatar_color, totp_enabled FROM users WHERE id = ?")
    .get(userId) as Row | undefined;
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`2fa-setup:${ip}`, 15, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: tErr("tooManyAttempts") }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  const flow = await verifyFlowToken(String(body?.setupToken || ""), "2fa-setup");
  if (!flow?.userId) {
    return NextResponse.json({ error: tErr("thisSetupLinkHasExpiredSign") }, { status: 401 });
  }
  const user = loadUser(flow.userId);
  if (!user || user.status === "suspended") {
    return NextResponse.json({ error: tErr("accountNotAvailable") }, { status: 403 });
  }
  // Setup at sign-in is only for accounts without 2FA; it can never replace an existing one.
  if (Number(user.totp_enabled) === 1) {
    return NextResponse.json({ error: tErr("twoFactorAuthenticationIsAlreadyOn") }, { status: 401 });
  }
  const secret = generateTotpSecret();
  const enrollToken = await signFlowToken("2fa-enroll", { userId: user.id, secret });
  return NextResponse.json({ secret, uri: buildTotpUri(user.email, secret), enrollToken });
}

const enrollSchema = z.object({
  enrollToken: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your app"),
});

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`2fa-setup:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: tErr("tooManyAttemptsRetryIn", { seconds: rl.retryAfterSec }) }, { status: 429 });
  }
  const parsed = enrollSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid code" }, { status: 400 });
  }
  const flow = await verifyFlowToken(parsed.data.enrollToken, "2fa-enroll");
  if (!flow?.userId || !flow.secret) {
    return NextResponse.json({ error: tErr("thisSetupLinkHasExpiredSign") }, { status: 401 });
  }
  const user = loadUser(flow.userId);
  if (!user || user.status === "suspended") {
    return NextResponse.json({ error: tErr("accountNotAvailable") }, { status: 403 });
  }
  // Setup at sign-in is only for accounts without 2FA; it can never replace an existing one.
  if (Number(user.totp_enabled) === 1) {
    return NextResponse.json({ error: tErr("twoFactorAuthenticationIsAlreadyOn") }, { status: 401 });
  }
  const db = getDb();
  const orgId = user.org_id || "org-default";
  const blocked = checkOrgIpPolicy(db, orgId, ip);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  if (!verifyTotpCode(flow.secret, parsed.data.code)) {
    return NextResponse.json({ error: tErr("thatCodeDidnTMatchCheck") }, { status: 400 });
  }

  db.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(flow.secret, user.id);
  generateRecoveryCodes(db, user.id);
  logSecurityEvent(db, {
    orgId,
    userId: user.id,
    actorEmail: user.email,
    type: "2fa.enabled",
    ip,
    userAgent: req.headers.get("user-agent") || "",
    detail: "set up at sign-in (required by organisation)",
  });
  return completeLogin(db, req, { ...user, org_id: orgId });
}
