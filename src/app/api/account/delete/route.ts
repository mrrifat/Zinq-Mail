import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, SESSION_COOKIE, verifyPassword } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { verifyTotpCode } from "@/lib/totp";
import { verifyAndConsumeRecoveryCode } from "@/lib/security/recovery-codes";
import { logSecurityEvent } from "@/lib/security/events";
import { requestMeta } from "@/lib/security/login-flow";
import { getUserPreferences } from "@/lib/settings/preferences";
import { getPersonalPlan, savePersonalPlan } from "@/lib/free/personal";
import { cancelCreemSubscription } from "@/lib/cloud/creem";
import {
  ACCOUNT_DELETE_GRACE_DAYS,
  DELETE_REASONS,
  scheduleAccountDeletion,
  selfDeleteEligibility,
} from "@/lib/account/deletion";
import { sendSystemEmail, webmailUrl } from "@/lib/mail/system-email";

export const dynamic = "force-dynamic";

function recoveryEmailOf(userId: string, mailbox: string): string {
  const r = (getUserPreferences(getDb(), userId).recoveryEmail || "").trim();
  return r && r.toLowerCase() !== mailbox.toLowerCase() ? r : "";
}

/** "jo•••@gmail.com": enough to recognise, not enough to harvest. */
function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "";
  return `${local.slice(0, 2)}${"\u2022".repeat(Math.max(1, Math.min(4, local.length - 2)))}@${domain}`;
}

/** What the Delete account card should show. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDb();
  const eligibility = selfDeleteEligibility(db, user);
  const plan = getPersonalPlan(db, user.id);
  const recovery = recoveryEmailOf(user.id, user.email);
  return NextResponse.json({
    ...eligibility,
    graceDays: ACCOUNT_DELETE_GRACE_DAYS,
    has2fa: user.totp_enabled === 1,
    hasRecoveryEmail: Boolean(recovery),
    recoveryEmail: recovery ? maskEmail(recovery) : "",
    personalActive: plan?.status === "active",
    reasons: Object.entries(DELETE_REASONS).map(([value, label]) => ({ value, label })),
  });
}

const schema = z.object({
  password: z.string().min(1),
  totpCode: z.string().optional(),
  confirmEmail: z.string().min(3),
  reason: z.string().max(40).optional(),
  feedback: z.string().max(500).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = checkRateLimit(`account-delete:${user.id}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` }, { status: 429 });
  }

  const db = getDb();
  const eligibility = selfDeleteEligibility(db, user);
  if (!eligibility.allowed) {
    const error =
      eligibility.reason === "last_owner"
        ? "You're the only owner. Delete the organisation from Admin > Settings instead."
        : "Ask your admin to remove your mailbox.";
    return NextResponse.json({ error, reason: eligibility.reason }, { status: 403 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter your password and your email address." }, { status: 400 });
  }
  if (parsed.data.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json({ error: "The email address doesn't match this account." }, { status: 400 });
  }

  const row = db.prepare("SELECT password_hash, totp_secret FROM users WHERE id = ?").get(user.id) as
    | { password_hash: string; totp_secret: string }
    | undefined;
  if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
    return NextResponse.json({ error: "Wrong password." }, { status: 401 });
  }
  if (user.totp_enabled === 1) {
    const code = (parsed.data.totpCode || "").trim();
    if (!code) return NextResponse.json({ error: "Enter your 2FA code.", requires2fa: true }, { status: 401 });
    const ok = (/^\d{6}$/.test(code) && verifyTotpCode(row.totp_secret, code)) || verifyAndConsumeRecoveryCode(db, user.id, code);
    if (!ok) return NextResponse.json({ error: "Wrong 2FA code.", requires2fa: true }, { status: 401 });
  }

  // Stop billing first: a deleted account must never be charged again.
  const plan = getPersonalPlan(db, user.id);
  if (plan?.status === "active" && plan.creem_subscription_id) {
    try {
      await cancelCreemSubscription(plan.creem_subscription_id);
    } catch (err) {
      console.error("[account-delete] Creem cancel failed", err);
      return NextResponse.json(
        { error: "We couldn't cancel your Personal plan, so nothing was deleted. Try again in a few minutes." },
        { status: 502 }
      );
    }
    savePersonalPlan(db, user.id, { status: "canceled" });
  }

  const recovery = recoveryEmailOf(user.id, user.email);
  const reason = parsed.data.reason
    ? `${parsed.data.reason}${parsed.data.feedback?.trim() ? `: ${parsed.data.feedback.trim()}` : ""}`
    : "";
  const { purgeAfter, cancelToken } = scheduleAccountDeletion(db, user, new Date(), {
    reason,
    notifyEmail: recovery || undefined,
  });
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "account.deletion_scheduled",
    ...requestMeta(req),
    detail: `purge after ${purgeAfter}`,
  });

  const when = new Date(purgeAfter).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  let emailed = false;
  if (recovery) {
    emailed = await sendSystemEmail({
      to: recovery,
      subject: "Your Zinq Mail account will be deleted",
      paragraphs: [
        `You asked us to delete ${user.email}. It's switched off now, and on ${when} we'll permanently delete its mail, contacts and settings.`,
        "Changed your mind? Cancel before then and everything stays as it was. We'll send you a reminder a few days before.",
      ],
      action: { label: "Cancel deletion", url: `${webmailUrl()}/account/cancel-deletion?token=${cancelToken}` },
      footnote: "If you didn't ask for this, cancel now and change your password.",
    });
  }

  const res = NextResponse.json({ ok: true, purgeAfter, emailed });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}
