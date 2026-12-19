import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cleanAffiliateCode } from "@/lib/cloud/affiliate-config";
import { ensureBillingTables } from "@/lib/cloud/billing-access";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { getPersonalPlan, savePersonalPlan } from "@/lib/free/personal";
import { getOrgContact } from "@/lib/cloud/signup-verify";
import { sendSystemEmail, webmailUrl } from "@/lib/mail/system-email";

/**
 * Zinq's own refer-a-team program, run entirely on zinqmail.com.
 *
 * Every user (free users too) gets a link: https://zinqmail.com/?via=CODE.
 * The ?via cookie and sign-up already save the code on the new organisation
 * (org_referrals). When that organisation makes its first payment, the person
 * who referred it earns one free month.
 *
 * A free month is added straight away when the referrer's team is on a trial
 * (the trial gets longer) or on a prepaid year (the year gets longer). A
 * free user's months wait until they start a team, and then lengthen its
 * trial. A team on a monthly Creem subscription gets its next renewal
 * refunded automatically (src/lib/cloud/referral-refunds.ts), one month per
 * renewal. Nobody has to do anything by hand.
 *
 * Creem affiliate codes (cash partners) use the same ?via link; checkout
 * only sends a code to Creem when it is not one of ours.
 */

export const REFERRAL_REWARD_DAYS = 30;
export const REFERRAL_MAX_MONTHS = 12;
const PLATFORM_ORG = "org-default";
const DAY = 86_400_000;

const readyDbs = new WeakSet<object>();
export function ensureReferralTables(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS referral_codes (
      user_id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS referral_rewards (
      referred_org_id TEXT PRIMARY KEY,
      referrer_user_id TEXT NOT NULL,
      months INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'pending',
      applied_org_id TEXT,
      created_at TEXT NOT NULL,
      applied_at TEXT
    )`
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS referral_refunds (
      transaction_id TEXT PRIMARY KEY,
      referred_org_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL
    )`
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS org_referrals (
      org_id TEXT PRIMARY KEY,
      affiliate_code TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`
  ).run();
  readyDbs.add(db);
}

function nowText(t = Date.now()): string {
  return new Date(t).toISOString().slice(0, 19).replace("T", " ");
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const v = value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function codeBase(email: string): string {
  const local = (email.split("@")[0] || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12);
  return local.length >= 3 ? local : "zinq";
}

/** The user's referral code, made on first use. */
export function getOrCreateReferralCode(db: DatabaseSync, userId: string, email: string): string {
  ensureReferralTables(db);
  const row = db.prepare("SELECT code FROM referral_codes WHERE user_id = ?").get(userId) as
    | { code: string }
    | undefined;
  if (row) return row.code;
  const base = codeBase(email);
  for (let i = 0; i < 8; i++) {
    const code = `${base}-${crypto.randomBytes(3).toString("hex").slice(0, 4)}`;
    const taken = db.prepare("SELECT user_id FROM referral_codes WHERE code = ?").get(code);
    if (taken) continue;
    db.prepare("INSERT OR IGNORE INTO referral_codes (user_id, code, created_at) VALUES (?, ?, ?)").run(
      userId,
      code,
      nowText()
    );
    const saved = db.prepare("SELECT code FROM referral_codes WHERE user_id = ?").get(userId) as
      | { code: string }
      | undefined;
    if (saved) return saved.code;
  }
  throw new Error("could not make a referral code");
}

/** The user who owns this code, or null when it is not ours (e.g. a Creem affiliate code). */
export function findReferrerByCode(db: DatabaseSync, rawCode: string | null | undefined): string | null {
  const code = cleanAffiliateCode(rawCode);
  if (!code) return null;
  ensureReferralTables(db);
  const row = db.prepare("SELECT user_id FROM referral_codes WHERE code = ?").get(code.toLowerCase()) as
    | { user_id: string }
    | undefined;
  return row?.user_id ?? null;
}

/** Called on a team's paid event. Earns the referrer one free month, once per referred team. */
export function rewardReferral(db: DatabaseSync, referredOrgId: string): void {
  try {
    ensureReferralTables(db);
    const ref = db.prepare("SELECT affiliate_code FROM org_referrals WHERE org_id = ?").get(referredOrgId) as
      | { affiliate_code: string }
      | undefined;
    const referrer = findReferrerByCode(db, ref?.affiliate_code);
    if (!referrer) return;
    const user = db.prepare("SELECT org_id FROM users WHERE id = ?").get(referrer) as { org_id: string } | undefined;
    if (!user || user.org_id === referredOrgId) return; // no rewards for referring yourself
    const earned = db
      .prepare("SELECT COUNT(*) AS n FROM referral_rewards WHERE referrer_user_id = ?")
      .get(referrer) as { n: number | string };
    if (Number(earned.n) >= REFERRAL_MAX_MONTHS) return;
    const res = db.prepare(
      "INSERT INTO referral_rewards (referred_org_id, referrer_user_id, months, status, created_at) VALUES (?, ?, 1, 'pending', ?) ON CONFLICT (referred_org_id) DO NOTHING"
    ).run(referredOrgId, referrer, nowText()) as { changes?: number | bigint };
    if (Number(res?.changes || 0) === 0) return;
    const added = applyPendingRewards(db, referrer);
    tellReferrer(
      db,
      referrer,
      added > 0 ? (user.org_id === FREE_ORG_ID ? "personal" : "added") : rewardPlan(db, user.org_id)
    );
  } catch (err) {
    // A referral reward must never break a payment webhook.
    console.error("[Zinq Referral] reward failed:", err);
  }
}

type RewardPlan = "added" | "personal" | "monthly" | "yearly" | "later";

/** How a waiting month will reach this team. */
function rewardPlan(db: DatabaseSync, orgId: string): RewardPlan {
  if (!orgId || orgId === FREE_ORG_ID || orgId === PLATFORM_ORG) return "later";
  ensureBillingTables(db);
  const bill = db.prepare("SELECT billing_cycle FROM org_billing WHERE org_id = ?").get(orgId) as
    | { billing_cycle: string | null }
    | undefined;
  if (bill?.billing_cycle === "monthly") return "monthly";
  if (bill?.billing_cycle === "yearly") return "yearly";
  return "later";
}

/** Short email to the person who referred the team. Never throws. */
function tellReferrer(db: DatabaseSync, userId: string, plan: RewardPlan) {
  try {
    const user = db.prepare("SELECT email, org_id FROM users WHERE id = ?").get(userId) as
      | { email: string; org_id: string }
      | undefined;
    if (!user) return;
    const to = (user.org_id && getOrgContact(db, user.org_id)) || user.email;
    const how: Record<RewardPlan, string> = {
      added: "We've already added it: your trial or prepaid year now runs 30 days longer.",
      personal:
        "We've already added it: you have Zinq Personal for 30 more days (10 GB, no footer, extra addresses). It ends on its own, nothing to pay.",
      monthly: "Your next monthly Zinq payment will be refunded in full, automatically. You don't need to do anything.",
      yearly: `Free months add up on your account. Once you have ${REFERRAL_MAX_MONTHS}, your next yearly payment is refunded in full, automatically.`,
      later: "It's saved on your account and is added as soon as you start a team on Zinq.",
    };
    void sendSystemEmail({
      to,
      subject: "You earned a free month of Zinq Mail",
      paragraphs: ["A team you referred just paid for Zinq Mail, so you've earned one free month.", how[plan]],
      action: { label: "See my referrals", url: `${webmailUrl()}/settings?tab=account` },
    }).catch(() => false);
  } catch (err) {
    console.error("[Zinq Referral] could not email referrer:", err);
  }
}

/**
 * For a team's renewal: takes `need` waiting months earned by people in this
 * team (1 for a monthly payment, 12 for a yearly one) and marks them as being
 * refunded. Returns their ids, or null when the team hasn't earned enough.
 */
export function reserveMonthsForRefund(db: DatabaseSync, orgId: string, transactionId: string, need: number): string[] | null {
  ensureReferralTables(db);
  const already = db.prepare("SELECT transaction_id FROM referral_refunds WHERE transaction_id = ?").get(transactionId);
  if (already) return null;
  const rows = db
    .prepare(
      `SELECT r.referred_org_id FROM referral_rewards r
         JOIN users u ON u.id = r.referrer_user_id
        WHERE u.org_id = ? AND r.status = 'pending'
        ORDER BY r.created_at LIMIT ?`
    )
    .all(orgId, need) as Array<{ referred_org_id: string }>;
  if (rows.length < need) return null;
  const ids: string[] = [];
  for (const r of rows) {
    const res = db
      .prepare("UPDATE referral_rewards SET status = 'refunding', applied_org_id = ? WHERE referred_org_id = ? AND status = 'pending'")
      .run(orgId, r.referred_org_id) as { changes?: number | bigint };
    if (Number(res?.changes || 0) > 0) ids.push(r.referred_org_id);
  }
  if (ids.length < need) {
    for (const id of ids) {
      db.prepare("UPDATE referral_rewards SET status = 'pending' WHERE referred_org_id = ? AND status = 'refunding'").run(id);
    }
    return null;
  }
  db.prepare(
    "INSERT INTO referral_refunds (transaction_id, referred_org_id, org_id, status, created_at) VALUES (?, ?, ?, 'requested', ?) ON CONFLICT (transaction_id) DO NOTHING"
  ).run(transactionId, ids.join(","), orgId, nowText());
  return ids;
}

/** Records how the renewal refund went. A failed one goes back to waiting for the next renewal. */
export function finishRefund(db: DatabaseSync, ids: string[], transactionId: string, ok: boolean, detail: string) {
  ensureReferralTables(db);
  for (const id of ids) {
    if (ok) {
      db.prepare("UPDATE referral_rewards SET status = 'applied', applied_at = ? WHERE referred_org_id = ? AND status = 'refunding'").run(nowText(), id);
    } else {
      db.prepare("UPDATE referral_rewards SET status = 'pending' WHERE referred_org_id = ? AND status = 'refunding'").run(id);
    }
  }
  db.prepare("UPDATE referral_refunds SET status = ?, detail = ? WHERE transaction_id = ?").run(
    ok ? "refunded" : "failed",
    detail.slice(0, 300),
    transactionId
  );
}

/**
 * Adds a user's waiting free months to their team, when the team's end date
 * is ours to move (trial or prepaid year). Returns how many months were added.
 */
export function applyPendingRewards(db: DatabaseSync, userId: string): number {
  ensureReferralTables(db);
  const user = db.prepare("SELECT org_id FROM users WHERE id = ?").get(userId) as { org_id: string } | undefined;
  const orgId = user?.org_id;
  if (!orgId || orgId === PLATFORM_ORG) return 0;
  if (orgId === FREE_ORG_ID) return applyRewardsAsPersonal(db, userId);
  const pending = db
    .prepare("SELECT referred_org_id, months FROM referral_rewards WHERE referrer_user_id = ? AND status = 'pending'")
    .all(userId) as Array<{ referred_org_id: string; months: number | string }>;
  const months = pending.reduce((sum, r) => sum + Number(r.months || 0), 0);
  if (months <= 0) return 0;
  const add = months * REFERRAL_REWARD_DAYS * DAY;

  const org = db.prepare("SELECT billing_status, trial_ends_at FROM organisations WHERE id = ?").get(orgId) as
    | { billing_status: string | null; trial_ends_at: string | null }
    | undefined;
  if (!org) return 0;
  const status = (org.billing_status || "trialing").toLowerCase();
  let moved = false;

  if (status === "trialing") {
    const end = Math.max(Date.now(), parseTime(org.trial_ends_at) ?? Date.now());
    db.prepare("UPDATE organisations SET trial_ends_at = ? WHERE id = ?").run(nowText(end + add), orgId);
    moved = true;
  } else if (status === "active") {
    ensureBillingTables(db);
    const bill = db
      .prepare("SELECT billing_cycle, current_period_end FROM org_billing WHERE org_id = ?")
      .get(orgId) as { billing_cycle: string | null; current_period_end: string | null } | undefined;
    if (bill?.billing_cycle === "once") {
      const end = Math.max(Date.now(), parseTime(bill.current_period_end) ?? Date.now());
      db.prepare("UPDATE org_billing SET current_period_end = ? WHERE org_id = ?").run(nowText(end + add), orgId);
      moved = true;
    }
  }
  if (!moved) return 0;
  const stamp = nowText();
  for (const r of pending) {
    db.prepare(
      "UPDATE referral_rewards SET status = 'applied', applied_org_id = ?, applied_at = ? WHERE referred_org_id = ? AND status = 'pending'"
    ).run(orgId, stamp, r.referred_org_id);
  }
  return months;
}

/**
 * Free users get their months as Zinq Personal: 30 days each, added at once
 * and ending on their own (no payment, nothing renews). People who already
 * pay for Personal through Creem keep their months waiting, for a team later.
 */
function applyRewardsAsPersonal(db: DatabaseSync, userId: string): number {
  const plan = getPersonalPlan(db, userId);
  const planEnd = parseTime(plan?.current_period_end);
  const paying = plan?.status === "active" && Boolean(plan.creem_subscription_id) && !plan.cancel_at_period_end;
  if (paying) return 0;
  const pending = db
    .prepare("SELECT referred_org_id, months FROM referral_rewards WHERE referrer_user_id = ? AND status = 'pending'")
    .all(userId) as Array<{ referred_org_id: string; months: number | string }>;
  const months = pending.reduce((sum, r) => sum + Number(r.months || 0), 0);
  if (months <= 0) return 0;
  const activeEnd = plan?.status === "active" && planEnd && planEnd > Date.now() ? planEnd : Date.now();
  savePersonalPlan(db, userId, {
    status: "active",
    periodEnd: nowText(activeEnd + months * REFERRAL_REWARD_DAYS * DAY),
    cancelAtPeriodEnd: true,
  });
  const stamp = nowText();
  for (const r of pending) {
    db.prepare(
      "UPDATE referral_rewards SET status = 'applied', applied_org_id = ?, applied_at = ? WHERE referred_org_id = ? AND status = 'pending'"
    ).run(FREE_ORG_ID, stamp, r.referred_org_id);
  }
  return months;
}

export interface ReferralStats {
  code: string;
  signups: number;
  paying: number;
  monthsApplied: number;
  monthsPending: number;
}

export function getReferralStats(db: DatabaseSync, userId: string, email: string): ReferralStats {
  const code = getOrCreateReferralCode(db, userId, email);
  const signups = db.prepare("SELECT COUNT(*) AS n FROM org_referrals WHERE affiliate_code = ?").get(code) as {
    n: number | string;
  };
  const rewards = db
    .prepare("SELECT status, months FROM referral_rewards WHERE referrer_user_id = ?")
    .all(userId) as Array<{ status: string; months: number | string }>;
  let monthsApplied = 0;
  let monthsPending = 0;
  for (const r of rewards) {
    if (r.status === "applied") monthsApplied += Number(r.months || 0);
    else monthsPending += Number(r.months || 0);
  }
  return { code, signups: Number(signups.n || 0), paying: rewards.length, monthsApplied, monthsPending };
}

/** Pending rewards for the superadmin Revenue page. */
export function listPendingRewards(db: DatabaseSync) {
  ensureReferralTables(db);
  return db
    .prepare(
      `SELECT r.referred_org_id, r.referrer_user_id, r.months, r.created_at,
              u.email AS referrer_email, u.org_id AS referrer_org_id,
              o.creem_subscription_id AS referrer_subscription_id
         FROM referral_rewards r
         LEFT JOIN users u ON u.id = r.referrer_user_id
         LEFT JOIN organisations o ON o.id = u.org_id
        WHERE r.status IN ('pending', 'refunding')
        ORDER BY r.created_at`
    )
    .all() as Array<{
    referred_org_id: string;
    referrer_user_id: string;
    months: number;
    created_at: string;
    referrer_email: string | null;
    referrer_org_id: string | null;
    referrer_subscription_id: string | null;
  }>;
}
