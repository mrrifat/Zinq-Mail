import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cleanAffiliateCode } from "@/lib/cloud/affiliate-config";
import { ensureBillingTables } from "@/lib/cloud/billing-access";
import { FREE_ORG_ID } from "@/lib/free/constants";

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
 * trial. A team on a Creem subscription can't be paused from here, so its
 * months wait as "pending" and platform staff apply them (refund a month in
 * Creem) from the superadmin Revenue page.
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
    db.prepare(
      "INSERT INTO referral_rewards (referred_org_id, referrer_user_id, months, status, created_at) VALUES (?, ?, 1, 'pending', ?) ON CONFLICT (referred_org_id) DO NOTHING"
    ).run(referredOrgId, referrer, nowText());
    applyPendingRewards(db, referrer);
  } catch (err) {
    // A referral reward must never break a payment webhook.
    console.error("[Zinq Referral] reward failed:", err);
  }
}

/**
 * Adds a user's waiting free months to their team, when the team's end date
 * is ours to move (trial or prepaid year). Returns how many months were added.
 */
export function applyPendingRewards(db: DatabaseSync, userId: string): number {
  ensureReferralTables(db);
  const user = db.prepare("SELECT org_id FROM users WHERE id = ?").get(userId) as { org_id: string } | undefined;
  const orgId = user?.org_id;
  if (!orgId || orgId === FREE_ORG_ID || orgId === PLATFORM_ORG) return 0;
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

/** Platform staff applied a pending month by hand (e.g. refunded a month in Creem). */
export function markRewardApplied(db: DatabaseSync, referredOrgId: string): boolean {
  ensureReferralTables(db);
  const res = db
    .prepare(
      "UPDATE referral_rewards SET status = 'applied', applied_at = ? WHERE referred_org_id = ? AND status = 'pending'"
    )
    .run(nowText(), referredOrgId) as { changes?: number | bigint };
  return Number(res?.changes || 0) > 0;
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
        WHERE r.status = 'pending'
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
