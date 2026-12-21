import { isPlatformUser } from "@/lib/superadmin-auth";
import { hasPasskey } from "@/lib/security/passkeys";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, getDbAdapter } from "@/lib/db";
import { verifyPassword } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { verifyTotpCode } from "@/lib/totp";
import { verifyAndConsumeRecoveryCode } from "@/lib/security/recovery-codes";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { logSecurityEvent } from "@/lib/security/events";
import { completeLogin, requestMeta, signFlowToken } from "@/lib/security/login-flow";
import { getMustChangePassword } from "@/lib/admin/invites";
import { checkOrgIpPolicy, getOrgSecurityPolicy } from "@/lib/security/org-policy";
import { getSsoConfig } from "@ee/sso";
import { getScheduledDeletion } from "@/lib/account/deletion";

/**
 * A bcrypt hash of a throwaway value, checked when the account doesn't exist
 * so the answer takes as long as a real wrong password. Without it, a fast
 * "Invalid email or password" tells an attacker which addresses are real.
 */
const TIMING_HASH = "$2b$10$5FWS8I3cdDAOZPIQZzIEz.fwpgdSCVP.xBtQiCpArW6gysjedcxP6";

/** Failed sign-ins for addresses that don't exist, kept apart from every organisation. */
const UNKNOWN_ACCOUNT_ORG = "none";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const rl = checkRateLimit(`login:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many login attempts. Retry in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid email and password required" },
        { status: 400 }
      );
    }

    const db = getDb();
    const adapter = getDbAdapter();
    const user = await adapter.queryOneAsync<{
      id: string;
      email: string;
      name: string;
      org_id: string;
      password_hash: string;
      role: string;
      status: string;
      avatar_color: string;
      totp_enabled: number;
      totp_secret: string;
    }>(
      "SELECT id, email, name, org_id, password_hash, role, status, avatar_color, totp_enabled, totp_secret FROM users WHERE lower(email) = ?",
      parsed.data.email.toLowerCase()
    );

    if (!user) {
      await verifyPassword(parsed.data.password, TIMING_HASH);
      // Seen on the platform Security page: one address trying many made-up accounts.
      logSecurityEvent(db, {
        orgId: UNKNOWN_ACCOUNT_ORG,
        actorEmail: parsed.data.email.toLowerCase(),
        type: "login.failed",
        ...requestMeta(req),
        detail: "no such account",
      });
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (user.status === "suspended") {
      // Only someone who knows the password learns that the mailbox is suspended.
      if (!(await verifyPassword(parsed.data.password, user.password_hash))) {
        logSecurityEvent(db, {
          orgId: user.org_id || "org-default",
          userId: user.id,
          actorEmail: user.email,
          type: "login.failed",
          ...requestMeta(req),
          detail: "wrong password (suspended mailbox)",
        });
        return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
      }
      // Scheduled for deletion: after the right password, offer to cancel.
      const pending = getScheduledDeletion(db, user.id);
      if (pending) {
        return NextResponse.json(
          {
            error: "This account is scheduled for deletion.",
            deletionScheduled: true,
            purgeAfter: pending.purge_after,
            cancelToken: await signFlowToken("cancel-deletion", { userId: user.id }, 900),
          },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: "This mailbox is suspended. Contact your administrator." },
        { status: 403 }
      );
    }

    const orgId = user.org_id || "org-default";
    const eeStatus = getOrgEnterpriseStatus(orgId);
    if (eeStatus.active && eeStatus.features.samlSso) {
      const sso = getSsoConfig(db, orgId);
      if (sso.enabled && sso.enforce_sso) {
        return NextResponse.json(
          {
            error: "Single Sign-On (SSO) is enforced for your organisation.",
            enforceSso: true,
          },
          { status: 403 }
        );
      }
    }

    const meta = requestMeta(req);
    const ipBlocked = checkOrgIpPolicy(db, orgId, ip);
    if (ipBlocked) {
      logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.blocked_ip", ...meta });
      return NextResponse.json({ error: ipBlocked }, { status: 403 });
    }

    const valid = await verifyPassword(parsed.data.password, user.password_hash);
    if (!valid) {
      logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.failed", ...meta, detail: "wrong password" });
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (user.totp_enabled === 1) {
      if (!parsed.data.totpCode) {
        return NextResponse.json(
          {
            requires2fa: true,
            error: "Enter your 6-digit authenticator code or a backup recovery code",
          },
          { status: 401 }
        );
      }
      const codeInput = parsed.data.totpCode.trim();
      const isTotp = /^\d{6}$/.test(codeInput) && verifyTotpCode(user.totp_secret, codeInput);
      const isRecovery = !isTotp && verifyAndConsumeRecoveryCode(db, user.id, codeInput);
      if (!isTotp && !isRecovery) {
        logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.failed", ...meta, detail: "wrong 2FA code" });
        return NextResponse.json(
          { requires2fa: true, error: "Invalid 2FA or recovery code" },
          { status: 401 }
        );
      }
      if (isRecovery) {
        logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.recovery_code_used", ...meta });
      }
    } else if ((getOrgSecurityPolicy(db, orgId).require2fa || isPlatformUser(db, user)) && hasPasskey(db, user.id)) {
      // Their second factor is a passkey: a password alone isn't enough.
      return NextResponse.json(
        {
          requiresPasskey: true,
          error: "This account needs two-factor sign-in. Use \"Sign in with a passkey\" instead.",
        },
        { status: 401 }
      );
    } else if (getOrgSecurityPolicy(db, orgId).require2fa) {
      // The organisation requires 2FA and this user hasn't set it up yet:
      // no session until they do (finished at /api/auth/2fa-setup).
      const setupToken = await signFlowToken("2fa-setup", { userId: user.id });
      return NextResponse.json(
        {
          requires2faSetup: true,
          setupToken,
          error: "Your organisation requires two-factor authentication. Set it up to continue.",
        },
        { status: 401 }
      );
    }

    if (getMustChangePassword(db, user.id)) {
      const flowToken = await signFlowToken("password-change", { userId: user.id });
      return NextResponse.json(
        {
          requiresPasswordChange: true,
          flowToken,
          error: "Choose a new password before signing in.",
        },
        { status: 401 }
      );
    }

    return completeLogin(db, req, { ...user, org_id: orgId });
  } catch (err) {
    console.error("[Login Error]", err);
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}
