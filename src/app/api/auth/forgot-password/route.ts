import { orgPasswordError } from "@/lib/security/password-policy";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getUserPreferences } from "@/lib/settings/preferences";
import { sendEmail } from "@/lib/mail/sender";
import { publicOrigin } from "@/lib/site/gate";
import { logSecurityEvent } from "@/lib/security/events";
import {
  consumePasswordResetToken,
  peekPasswordResetTokenUser,
  createPasswordResetToken,
  verifyUserRecoveryPhrase,
} from "@/lib/security/account-recovery";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function canonicalResetOrigin(req: NextRequest): string {
  const configured = (
    process.env.ZINQ_WEBMAIL_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (configured) return configured;
  return publicOrigin(req);
}

const schema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("email"),
    email: z.string().email(),
  }),
  z.object({
    mode: z.literal("phrase"),
    email: z.string().email(),
    phrase: z.string().min(10),
    newPassword: z.string().min(8).max(200),
  }),
  z.object({
    mode: z.literal("token"),
    token: z.string().min(16),
    newPassword: z.string().min(8).max(200),
  }),
]);

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`forgot-pw:${getClientIp(req.headers)}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many recovery attempts. Please try again later." },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid request" },
      { status: 400 }
    );
  }

  const db = getDb();

  if (parsed.data.mode === "email") {
    const emailLower = parsed.data.email.trim().toLowerCase();
    const acctRl = checkRateLimit(`forgot-pw-email:${emailLower}`, 5, 15 * 60_000);
    if (!acctRl.allowed) {
      return NextResponse.json({
        ok: true,
        message: "If a recovery email is configured for this account, a reset link has been sent.",
      });
    }
    const user = db
      .prepare("SELECT id, email, name, status FROM users WHERE email = ?")
      .get(emailLower) as
      | { id: string; email: string; name: string; status: string }
      | undefined;

    if (user && user.status === "active") {
      const prefs = getUserPreferences(db, user.id);
      const recoveryEmail = (prefs.recoveryEmail || "").trim();
      if (recoveryEmail && recoveryEmail.includes("@")) {
        const token = createPasswordResetToken(user.id);
        const resetUrl = `${canonicalResetOrigin(req)}/forgot-password?token=${encodeURIComponent(token)}`;
        const domain = user.email.split("@")[1] || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com";
        const displayName = escapeHtml(user.name || user.email);
        const safeEmail = escapeHtml(user.email);
        const safeUrl = escapeHtml(resetUrl);
        const textBody = `Hi ${user.name || user.email},\n\nUse this link within 30 minutes to reset the password for ${user.email}:\n\n${resetUrl}\n\nIf you did not request this, you can safely ignore this message.`;
        await sendEmail({
          senderUserId: user.id,
          fromEmail: `no-reply@${domain}`,
          fromName: "Zinq Mail",
          to: [recoveryEmail],
          subject: "Reset your Zinq Mail password",
          textBody,
          htmlBody: `<p>Hi ${displayName},</p><p>Use this link within 30 minutes to reset the password for <strong>${safeEmail}</strong>:</p><p><a href="${safeUrl}">${safeUrl}</a></p><p>If you did not request this, you can safely ignore this message.</p>`,
        }).catch(() => {});
      }
    }

    return NextResponse.json({
      ok: true,
      message: "If a recovery email is configured for this account, a reset link has been sent.",
    });
  }

  if (parsed.data.mode === "phrase") {
    const emailLower = parsed.data.email.trim().toLowerCase();
    const acctRl = checkRateLimit(`forgot-pw-phrase:${emailLower}`, 5, 15 * 60_000);
    if (!acctRl.allowed) {
      return NextResponse.json(
        { error: "Too many recovery attempts. Please try again later." },
        { status: 429 }
      );
    }
    const user = db
      .prepare("SELECT id, org_id, email, status FROM users WHERE email = ?")
      .get(emailLower) as
      | { id: string; org_id: string; email: string; status: string }
      | undefined;

    if (!user || user.status !== "active" || !verifyUserRecoveryPhrase(user.id, parsed.data.phrase)) {
      return NextResponse.json(
        { error: "Invalid email address or 12-word recovery phrase." },
        { status: 403 }
      );
    }

    const policyError = orgPasswordError(db, user.org_id, parsed.data.newPassword);
    if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });

    const newHash = await hashPassword(parsed.data.newPassword);
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, user.id);
    db.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?").run(user.id);
    logSecurityEvent(db, {
      orgId: user.org_id || "org-default",
      userId: user.id,
      actorEmail: user.email,
      type: "password.changed",
      ip: getClientIp(req.headers),
      userAgent: req.headers.get("user-agent") || "",
      detail: "Reset via 12-word recovery phrase",
    });
    return NextResponse.json({ ok: true, message: "Password updated. You can now sign in." });
  }

  // mode === "token"
  // Check the organisation's password rules before the link is used up.
  const peekedUserId = peekPasswordResetTokenUser(parsed.data.token);
  if (peekedUserId) {
    const peeked = db.prepare("SELECT org_id FROM users WHERE id = ?").get(peekedUserId) as { org_id: string } | undefined;
    const policyError = orgPasswordError(db, peeked?.org_id, parsed.data.newPassword);
    if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });
  }

  const userId = consumePasswordResetToken(parsed.data.token);
  if (!userId) {
    return NextResponse.json(
      { error: "This reset link is invalid or has expired." },
      { status: 400 }
    );
  }

  const targetUser = db
    .prepare("SELECT org_id, email FROM users WHERE id = ?")
    .get(userId) as { org_id: string; email: string } | undefined;
  const newHash = await hashPassword(parsed.data.newPassword);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, userId);
  db.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?").run(userId);
  logSecurityEvent(db, {
    orgId: targetUser?.org_id || "org-default",
    userId,
    actorEmail: targetUser?.email || "",
    type: "password.changed",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
    detail: "Reset via recovery email link",
  });
  return NextResponse.json({ ok: true, message: "Password updated. You can now sign in." });
}
