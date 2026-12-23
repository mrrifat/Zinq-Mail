import { getSsoConfig } from "@ee/sso";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { getOrgSecurityPolicy } from "@/lib/security/org-policy";
import { orgPasswordError } from "@/lib/security/password-policy";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { buildTotpUri, generateTotpSecret, verifyTotpCode } from "@/lib/totp";
import { generateRecoveryCodes } from "@/lib/security/recovery-codes";
import { completeLogin, signFlowToken, verifyFlowToken } from "@/lib/security/login-flow";
import { getValidInviteByToken } from "@/lib/admin/invites";
import { canCreateMailboxInOrg } from "@/lib/cloud/plans";
import { companyBrandingFor } from "@/lib/branding";
import { isCloudEdition } from "@/lib/edition";
import { seedWelcomeMessages } from "@/lib/seed-demo";
import { logSecurityEvent } from "@/lib/security/events";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim() || "";
  if (!token) {
    return NextResponse.json({ error: "Missing invite token" }, { status: 400 });
  }

  const db = getDb();
  const invite = getValidInviteByToken(db, token);
  if (!invite) {
    return NextResponse.json(
      { error: "This invitation is invalid or has expired." },
      { status: 404 }
    );
  }

  // Generate an optional 2FA secret + signed enroll token so the user can turn on 2FA right away.
  const secret = generateTotpSecret();
  const enrollToken = await signFlowToken("invite-2fa", { inviteId: invite.id, secret }, 3600);

  return NextResponse.json({
    invite: {
      email: invite.email,
      name: invite.name,
      role: invite.role,
      orgName: invite.org_name,
      expiresAt: invite.expires_at,
    },
    companyBranding: companyBrandingFor(db, invite.org_id),
    totp: {
      secret,
      uri: buildTotpUri(invite.email, secret),
      enrollToken,
    },
  });
}

const acceptSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(10, "Password must be at least 10 characters").max(128),
  enable2fa: z.boolean().optional(),
  enrollToken: z.string().optional(),
  totpCode: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`invite-accept:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many attempts. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = acceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  const db = getDb();
  const invite = getValidInviteByToken(db, parsed.data.token);
  if (!invite) {
    return NextResponse.json(
      { error: "This invitation is invalid, already used, or has expired." },
      { status: 404 }
    );
  }

  let totpEnabled = 0;
  let totpSecret = "";
  if (parsed.data.enable2fa) {
    if (!parsed.data.enrollToken || !parsed.data.totpCode || !/^\d{6}$/.test(parsed.data.totpCode.trim())) {
      return NextResponse.json(
        { error: "Enter the 6-digit code from your authenticator app" },
        { status: 400 }
      );
    }
    const flow = await verifyFlowToken(parsed.data.enrollToken, "invite-2fa");
    if (!flow || flow.inviteId !== invite.id || !flow.secret) {
      return NextResponse.json(
        { error: "2FA setup expired. Reload the page and try again." },
        { status: 400 }
      );
    }
    if (!verifyTotpCode(flow.secret, parsed.data.totpCode.trim())) {
      return NextResponse.json(
        { error: "That 6-digit code is incorrect." },
        { status: 400 }
      );
    }
    totpEnabled = 1;
    totpSecret = flow.secret;
  }

  // The organisation's sign-in rules apply from the first minute.
  if (totpEnabled !== 1 && getOrgSecurityPolicy(db, invite.org_id).require2fa) {
    return NextResponse.json(
      { error: "Your organisation requires two-factor authentication. Turn it on to finish setting up your mailbox." },
      { status: 400 }
    );
  }

  const existing = db
    .prepare("SELECT id FROM users WHERE lower(email) = ?")
    .get(invite.email.toLowerCase());
  if (existing) {
    return NextResponse.json(
      { error: "This mailbox already exists." },
      { status: 409 }
    );
  }

  if (isCloudEdition()) {
    const check = canCreateMailboxInOrg(db, invite.org_id, 1);
    if (!check.allowed) {
      return NextResponse.json({ error: check.reason }, { status: 403 });
    }
  }

  const domain = db
    .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
    .get(invite.domain_id, invite.org_id) as { id: string; name: string } | undefined;
  if (!domain) {
    return NextResponse.json({ error: "Domain no longer exists" }, { status: 404 });
  }

  const policyError = orgPasswordError(db, invite.org_id, parsed.data.password);
  if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(parsed.data.password);
  const avatarColor = "#4f46e5";

  db.prepare(
    `INSERT INTO users (
       id, email, name, password_hash, org_id, domain_id, role,
       storage_quota_bytes, totp_enabled, totp_secret, avatar_color
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    invite.email.toLowerCase(),
    invite.name,
    passwordHash,
    invite.org_id,
    invite.domain_id,
    invite.role,
    invite.quota_bytes,
    totpEnabled,
    totpSecret,
    avatarColor
  );

  db.prepare(
    "UPDATE org_invites SET accepted_at = datetime('now') WHERE id = ?"
  ).run(invite.id);

  createDefaultLabelsForUser(db, userId, { orgId: invite.org_id });
  seedWelcomeMessages(db, userId, invite.email.toLowerCase(), invite.name, domain.name, invite.role);

  let recoveryCodes: string[] | undefined;
  if (totpEnabled === 1) {
    recoveryCodes = generateRecoveryCodes(db, userId);
    logSecurityEvent(db, {
      orgId: invite.org_id,
      userId,
      actorEmail: invite.email.toLowerCase(),
      type: "2fa.enabled",
      ip,
      userAgent: req.headers.get("user-agent") || "",
    });
  }

  // With enforced single sign-on the mailbox is created, but signing in goes through the identity provider.
  const ee = getOrgEnterpriseStatus(invite.org_id);
  if (ee.active && ee.features.samlSso) {
    const sso = getSsoConfig(db, invite.org_id);
    if (sso.enabled && sso.enforce_sso) {
      return NextResponse.json({ ok: true, enforceSso: true, ...(recoveryCodes ? { recoveryCodes } : {}) }, { status: 201 });
    }
  }

  return completeLogin(
    db,
    req,
    {
      id: userId,
      email: invite.email.toLowerCase(),
      name: invite.name,
      org_id: invite.org_id,
      role: invite.role,
      avatar_color: avatarColor,
    },
    "login.success",
    recoveryCodes ? { recoveryCodes } : {}
  );
}
