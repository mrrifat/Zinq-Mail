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
  scheduleAccountDeletion,
  selfDeleteEligibility,
} from "@/lib/account/deletion";
import { sendSystemEmail, webmailUrl } from "@/lib/mail/system-email";
import { formatEmailDate, getEmailTranslator, getUserEmailLocale } from "@/lib/mail/email-i18n";
import { getErrorT } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

function recoveryEmailOf(userId: string, mailbox: string): string {
  const r = (getUserPreferences(getDb(), userId).recoveryEmail || "").trim();
  return r && r.toLowerCase() !== mailbox.toLowerCase() ? r : "";
}

/** What the Delete account card should show. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const eligibility = selfDeleteEligibility(db, user);
  const plan = getPersonalPlan(db, user.id);
  return NextResponse.json({
    ...eligibility,
    graceDays: ACCOUNT_DELETE_GRACE_DAYS,
    has2fa: user.totp_enabled === 1,
    hasRecoveryEmail: Boolean(recoveryEmailOf(user.id, user.email)),
    personalActive: plan?.status === "active",
  });
}

const schema = z.object({
  password: z.string().min(1),
  totpCode: z.string().optional(),
  confirmEmail: z.string().min(3),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });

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
    return NextResponse.json({ error: tErr("enterYourPasswordAndYourEmail") }, { status: 400 });
  }
  if (parsed.data.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json({ error: tErr("theEmailAddressDoesnTMatch") }, { status: 400 });
  }

  const row = db.prepare("SELECT password_hash, totp_secret FROM users WHERE id = ?").get(user.id) as
    | { password_hash: string; totp_secret: string }
    | undefined;
  if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
    return NextResponse.json({ error: tErr("wrongPassword") }, { status: 401 });
  }
  if (user.totp_enabled === 1) {
    const code = (parsed.data.totpCode || "").trim();
    if (!code) return NextResponse.json({ error: tErr("enterYour2faCode"), requires2fa: true }, { status: 401 });
    const ok = (/^\d{6}$/.test(code) && verifyTotpCode(row.totp_secret, code)) || verifyAndConsumeRecoveryCode(db, user.id, code);
    if (!ok) return NextResponse.json({ error: tErr("wrong2faCode"), requires2fa: true }, { status: 401 });
  }

  // Stop billing first: a deleted account must never be charged again.
  const plan = getPersonalPlan(db, user.id);
  if (plan?.status === "active" && plan.creem_subscription_id) {
    try {
      await cancelCreemSubscription(plan.creem_subscription_id);
    } catch (err) {
      console.error("[account-delete] Creem cancel failed", err);
      return NextResponse.json(
        { error: tErr("weCouldnTCancelYourPersonal") },
        { status: 502 }
      );
    }
    savePersonalPlan(db, user.id, { status: "canceled" });
  }

  const recovery = recoveryEmailOf(user.id, user.email);
  const { purgeAfter, cancelToken } = scheduleAccountDeletion(db, user);
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "account.deletion_scheduled",
    ...requestMeta(req),
    detail: `purge after ${purgeAfter}`,
  });

  const locale = getUserEmailLocale(db, user.id);
  const t = getEmailTranslator(locale);
  const when = formatEmailDate(new Date(purgeAfter), locale);
  let emailed = false;
  if (recovery) {
    emailed = await sendSystemEmail({
      locale,
      to: recovery,
      subject: t("accountDeletion.subject"),
      paragraphs: [
        t("accountDeletion.body", { email: user.email, date: when }),
        t("accountDeletion.changeMind"),
      ],
      action: { label: t("accountDeletion.action"), url: `${webmailUrl()}/account/cancel-deletion?token=${cancelToken}` },
      showLink: true,
      footnote: t("accountDeletion.footnote"),
      sentBecause: t("accountDeletion.sentBecause", { email: user.email }),
    });
  }

  const res = NextResponse.json({ ok: true, purgeAfter, emailed });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}
