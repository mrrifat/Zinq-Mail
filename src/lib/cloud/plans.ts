import type { DatabaseSync } from "node:sqlite";
import { getOrgBillingAccess } from "./billing-access";
import { SITE_URL } from "../marketing/site";

export type PlanId =
  | "free"
  | "solo"
  | "team"
  | "business"
  | "scale"
  | "enterprise";

export interface ZinqPlanDef {
  id: PlanId;
  name: string;
  yearlyPriceUsd: number;
  monthlyPriceUsd: number;
  maxMailboxes: number; // -1 = unlimited/custom
  pooledStorageBytes: number;
  maxDomains: number; // -1 = unlimited
  dailySendLimitPerMailbox: number;
  firstWeekSendLimitPerMailbox: number;
}

const GB = 1024 * 1024 * 1024;
const TB = 1024 * GB;

export const ZINQ_PLANS: Record<PlanId, ZinqPlanDef> = {
  free: {
    id: "free",
    name: "Free",
    yearlyPriceUsd: 0,
    monthlyPriceUsd: 0,
    maxMailboxes: 1,
    pooledStorageBytes: 1 * GB,
    maxDomains: 0,
    dailySendLimitPerMailbox: 50,
    firstWeekSendLimitPerMailbox: 10,
  },
  solo: {
    id: "solo",
    name: "Solo",
    yearlyPriceUsd: 4,
    monthlyPriceUsd: 5,
    maxMailboxes: 3,
    pooledStorageBytes: 15 * GB,
    maxDomains: 1,
    dailySendLimitPerMailbox: 500,
    firstWeekSendLimitPerMailbox: 500,
  },
  team: {
    id: "team",
    name: "Team",
    yearlyPriceUsd: 19,
    monthlyPriceUsd: 24,
    maxMailboxes: 15,
    pooledStorageBytes: 150 * GB,
    maxDomains: 3,
    dailySendLimitPerMailbox: 500,
    firstWeekSendLimitPerMailbox: 500,
  },
  business: {
    id: "business",
    name: "Business",
    yearlyPriceUsd: 49,
    monthlyPriceUsd: 59,
    maxMailboxes: 50,
    pooledStorageBytes: 750 * GB,
    maxDomains: -1,
    dailySendLimitPerMailbox: 500,
    firstWeekSendLimitPerMailbox: 500,
  },
  scale: {
    id: "scale",
    name: "Scale",
    yearlyPriceUsd: 149,
    monthlyPriceUsd: 179,
    maxMailboxes: 200,
    pooledStorageBytes: 4 * TB,
    maxDomains: -1,
    dailySendLimitPerMailbox: 1000,
    firstWeekSendLimitPerMailbox: 1000,
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    yearlyPriceUsd: 499,
    monthlyPriceUsd: 499,
    maxMailboxes: -1,
    pooledStorageBytes: 10 * TB,
    maxDomains: -1,
    dailySendLimitPerMailbox: 2000,
    firstWeekSendLimitPerMailbox: 2000,
  },
};

export interface OrgUsageSummary {
  plan: ZinqPlanDef;
  mailboxCount: number;
  maxMailboxes: number;
  mailboxUsagePct: number;
  nearBandLimit: boolean;
  pooledUsedBytes: number;
  pooledQuotaBytes: number;
  domainCount: number;
  maxDomains: number;
  billingStatus: string;
  trialEndsAt: string;
}

/**
 * Price of one 12-month one-time payment ("pay once", the only way Creem
 * takes Alipay): the yearly price plus 10%, since it doesn't renew.
 * Must match the CREEM_PRODUCT_<PLAN>_ONCE products in Creem.
 */
export function oneTimeYearPriceUsd(planId: PlanId): number {
  return Math.round(ZINQ_PLANS[planId].yearlyPriceUsd * 12 * 1.1);
}

export function getOrgUsageSummary(
  db: DatabaseSync,
  orgId: string
): OrgUsageSummary | null {
  const org = db
    .prepare(
      `SELECT plan_id, billing_status, trial_ends_at, pooled_quota_bytes, max_mailboxes, max_domains
       FROM organisations WHERE id = ?`
    )
    .get(orgId) as
    | {
        plan_id: string;
        billing_status: string;
        trial_ends_at: string;
        pooled_quota_bytes: number;
        max_mailboxes: number;
        max_domains: number;
      }
    | undefined;

  if (!org) return null;

  const plan = ZINQ_PLANS[(org.plan_id as PlanId) || "business"] || ZINQ_PLANS.business;
  const maxMailboxes = org.max_mailboxes || plan.maxMailboxes;
  const pooledQuotaBytes = org.pooled_quota_bytes || plan.pooledStorageBytes;
  const maxDomains = org.max_domains ?? plan.maxDomains;

  const userStats = db
    .prepare(
      `SELECT COUNT(*) as c, COALESCE(SUM(storage_used_bytes), 0) as used
       FROM users WHERE org_id = ?`
    )
    .get(orgId) as { c: number; used: number };

  const domainCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM domains WHERE org_id = ?")
      .get(orgId) as { c: number }
  ).c;

  const mailboxUsagePct =
    maxMailboxes > 0 ? Math.round((userStats.c / maxMailboxes) * 100) : 0;

  return {
    plan,
    mailboxCount: userStats.c,
    maxMailboxes,
    mailboxUsagePct,
    nearBandLimit: maxMailboxes > 0 && mailboxUsagePct >= 90,
    pooledUsedBytes: userStats.used,
    pooledQuotaBytes,
    domainCount,
    maxDomains,
    billingStatus: org.billing_status,
    trialEndsAt: org.trial_ends_at,
  };
}

export function canCreateMailboxInOrg(
  db: DatabaseSync,
  orgId: string,
  additionalCount = 1
): { allowed: boolean; reason?: string } {
  const summary = getOrgUsageSummary(db, orgId);
  if (!summary) return { allowed: false, reason: "Organisation not found" };
  const access = getOrgBillingAccess(db, orgId);
  if (!access.canGrow) {
    return { allowed: false, reason: access.message || "Choose a plan to add mailboxes." };
  }
  if (summary.maxMailboxes <= 0) return { allowed: true };

  if (summary.mailboxCount + additionalCount > summary.maxMailboxes) {
    return {
      allowed: false,
      reason: `Plan limit reached (${summary.mailboxCount}/${summary.maxMailboxes} mailboxes on ${summary.plan.name}). Upgrade your plan band to add more.`,
    };
  }
  return { allowed: true };
}

export function canAddDomainInOrg(
  db: DatabaseSync,
  orgId: string
): { allowed: boolean; reason?: string } {
  const summary = getOrgUsageSummary(db, orgId);
  if (!summary) return { allowed: false, reason: "Organisation not found" };
  const access = getOrgBillingAccess(db, orgId);
  if (!access.canGrow) {
    return { allowed: false, reason: access.message || "Choose a plan to add domains." };
  }
  if (summary.maxDomains < 0) return { allowed: true };
  if (summary.maxDomains === 0) {
    return {
      allowed: false,
      reason: "Custom domains require a Solo plan or higher.",
    };
  }
  if (summary.domainCount >= summary.maxDomains) {
    return {
      allowed: false,
      reason: `Domain limit reached (${summary.domainCount}/${summary.maxDomains} on ${summary.plan.name}).`,
    };
  }
  return { allowed: true };
}

/**
 * While an organisation is on its free trial nobody has paid yet, so a trial is
 * the cheapest way to try to send spam. Trial mailboxes get a low daily limit,
 * and the whole organisation shares one too. Both lift when a plan is paid.
 */
export const TRIAL_DAILY_SEND_PER_MAILBOX = 50;
export const TRIAL_DAILY_SEND_PER_ORG = 150;

/** Added to mail sent from an organisation on its free trial; gone once a plan is paid. */
export const TRIAL_FOOTER_TEXT = `Sent with Zinq Mail, business email at one flat price: ${SITE_URL}`;
export const TRIAL_FOOTER_HTML = `<p style="margin-top:16px;color:#6b7280;font-size:12px">Sent with <a href="${SITE_URL}" style="color:#6b7280">Zinq Mail</a>, business email at one flat price</p>`;

/** The shared Free organisation and the platform's own organisation are never "on trial". */
function isTrialOrg(orgId?: string | null, planId?: string | null, billingStatus?: string | null): boolean {
  return Boolean(orgId) && orgId !== "org-default" && planId !== "free" && (billingStatus || "").toLowerCase() === "trialing";
}

/** True while the person's organisation has not paid for a plan yet. */
export function senderOnTrial(db: DatabaseSync, userId: string): boolean {
  const row = db
    .prepare(
      "SELECT u.org_id, o.plan_id, o.billing_status FROM users u JOIN organisations o ON o.id = u.org_id WHERE u.id = ?"
    )
    .get(userId) as { org_id: string; plan_id: string | null; billing_status: string | null } | undefined;
  return row ? isTrialOrg(row.org_id, row.plan_id, row.billing_status) : false;
}

/**
 * Enforces per-mailbox daily fair-use sending limits (e.g. 500/day on paid Cloud,
 * 50/day on Zinq Free, 10/day during the first 7 days of a Free account), and
 * the lower limits of an organisation that is still on its free trial.
 */
export function checkAndRecordOutboundSend(
  db: DatabaseSync,
  userId: string,
  recipientCount: number
): { allowed: boolean; limit: number; used: number; reason?: string } {
  if (recipientCount <= 0) return { allowed: true, limit: 0, used: 0 };

  const user = db
    .prepare(
      `SELECT u.created_at, u.org_id, o.plan_id, o.billing_status
       FROM users u
       LEFT JOIN organisations o ON o.id = u.org_id
       WHERE u.id = ?`
    )
    .get(userId) as { created_at: string; org_id?: string; plan_id?: string; billing_status?: string | null } | undefined;

  const plan =
    ZINQ_PLANS[((user?.plan_id || "business") as PlanId)] || ZINQ_PLANS.business;

  let limit = plan.dailySendLimitPerMailbox;
  if (plan.id === "free" && user?.created_at) {
    const createdMs = new Date(
      user.created_at.endsWith("Z") ? user.created_at : `${user.created_at}Z`
    ).getTime();
    const ageDays = (Date.now() - createdMs) / (1000 * 60 * 60 * 24);
    if (ageDays < 7) {
      limit = plan.firstWeekSendLimitPerMailbox;
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const row = db
    .prepare(
      "SELECT count FROM outbound_send_log WHERE user_id = ? AND sent_date = ?"
    )
    .get(userId, today) as { count: number } | undefined;
  const used = row?.count || 0;

  const onTrial = isTrialOrg(user?.org_id, user?.plan_id, user?.billing_status);
  if (onTrial) {
    limit = Math.min(limit, TRIAL_DAILY_SEND_PER_MAILBOX);
    const org = db
      .prepare(
        `SELECT COALESCE(SUM(osl.count), 0) AS n FROM outbound_send_log osl
         JOIN users u ON u.id = osl.user_id
         WHERE u.org_id = ? AND osl.sent_date = ?`
      )
      .get(user!.org_id!, today) as { n: number | string };
    const orgUsed = Number(org?.n || 0);
    if (orgUsed + recipientCount > TRIAL_DAILY_SEND_PER_ORG) {
      return {
        allowed: false,
        limit: TRIAL_DAILY_SEND_PER_ORG,
        used: orgUsed,
        reason: `Your organisation is on its free trial, which can email up to ${TRIAL_DAILY_SEND_PER_ORG} outside recipients a day (${orgUsed} sent today). Choose a plan to lift this limit.`,
      };
    }
    if (used + recipientCount > limit) {
      return {
        allowed: false,
        limit,
        used,
        reason: `During the free trial each mailbox can email up to ${limit} outside recipients a day (${used} sent today). Choose a plan to lift this limit.`,
      };
    }
  }

  if (used + recipientCount > limit) {
    return {
      allowed: false,
      limit,
      used,
      reason: `Daily sending limit reached (${used}/${limit} external recipients today on ${plan.name}).`,
    };
  }

  db.prepare(
    `INSERT INTO outbound_send_log (user_id, sent_date, count)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, sent_date) DO UPDATE SET count = outbound_send_log.count + excluded.count`
  ).run(userId, today, recipientCount);

  return { allowed: true, limit, used: used + recipientCount };
}
