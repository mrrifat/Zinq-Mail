/**
 * Superadmin "Revenue" tab. Figures come from our own billing state (what
 * Creem webhooks told us), so they are a good guide, not the accounting
 * record: Creem's dashboard stays the source of truth for payouts.
 */
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";
import { ZINQ_PLANS, oneTimeYearPriceUsd, type PlanId } from "../cloud/plans";
import { PERSONAL_PRICE_MONTHLY_USD, ensurePersonalTable } from "../free/personal";
import { ensureBillingTables } from "../cloud/billing-access";

export interface RevenueSummary {
  mrrUsd: number;
  payingOrgs: number;
  personalSubscribers: number;
  byPlan: Array<{ planId: string; name: string; orgs: number; mrrUsd: number }>;
  trialsEndingSoon: Array<{ orgId: string; name: string; planId: string; trialEndsAt: string }>;
  cancellations30d: Array<{ orgId: string; name: string; at: string }>;
  signups: Array<{ day: string; business: number; free: number }>;
}

export function monthlyValueUsd(planId: string, cycle: string | null): number {
  const plan = ZINQ_PLANS[planId as PlanId];
  if (!plan) return 0;
  if (cycle === "monthly") return plan.monthlyPriceUsd;
  if (cycle === "once") return Math.round((oneTimeYearPriceUsd(plan.id) / 12) * 100) / 100;
  return plan.yearlyPriceUsd;
}

export function getRevenueSummary(db: DatabaseSync, now = Date.now()): RevenueSummary {
  ensureBillingTables(db);
  ensurePersonalTable(db);
  const paying = db
    .prepare(
      `SELECT o.id, o.plan_id, COALESCE(b.billing_cycle, o.billing_cycle) AS cycle
       FROM organisations o LEFT JOIN org_billing b ON b.org_id = o.id
       WHERE o.id <> ? AND o.billing_status = 'active' AND o.plan_id <> 'free'`
    )
    .all(FREE_ORG_ID) as Array<{ id: string; plan_id: string; cycle: string | null }>;

  const byPlanMap = new Map<string, { orgs: number; mrrUsd: number }>();
  let mrr = 0;
  for (const o of paying) {
    const v = monthlyValueUsd(o.plan_id, o.cycle);
    mrr += v;
    const cur = byPlanMap.get(o.plan_id) || { orgs: 0, mrrUsd: 0 };
    cur.orgs++;
    cur.mrrUsd += v;
    byPlanMap.set(o.plan_id, cur);
  }
  const personal = Number(
    (db.prepare("SELECT COUNT(*) AS n FROM personal_plans WHERE status = 'active'").get() as { n: number | string }).n || 0
  );
  if (personal > 0) {
    byPlanMap.set("personal", { orgs: personal, mrrUsd: personal * PERSONAL_PRICE_MONTHLY_USD });
    mrr += personal * PERSONAL_PRICE_MONTHLY_USD;
  }

  const nowIso = new Date(now).toISOString();
  const weekIso = new Date(now + 7 * 86400000).toISOString();
  const trials = db
    .prepare(
      `SELECT id, name, plan_id, trial_ends_at FROM organisations
       WHERE id <> ? AND billing_status = 'trialing' AND trial_ends_at <> '' AND trial_ends_at >= ? AND trial_ends_at <= ?
       ORDER BY trial_ends_at`
    )
    .all(FREE_ORG_ID, nowIso, weekIso) as Array<{ id: string; name: string; plan_id: string; trial_ends_at: string }>;

  const monthAgoIso = new Date(now - 30 * 86400000).toISOString();
  const cancels = db
    .prepare(
      `SELECT o.id, o.name, b.updated_at FROM org_billing b JOIN organisations o ON o.id = b.org_id
       WHERE b.last_event_type IN ('subscription.canceled', 'subscription.expired', 'subscription.scheduled_cancel')
         AND b.updated_at >= ? ORDER BY b.updated_at DESC`
    )
    .all(monthAgoIso) as Array<{ id: string; name: string; updated_at: string }>;

  const sinceDay = new Date(now - 29 * 86400000).toISOString().slice(0, 10);
  const orgsCreated = db
    .prepare("SELECT created_at FROM organisations WHERE id <> ? AND created_at >= ?")
    .all(FREE_ORG_ID, sinceDay) as Array<{ created_at: string }>;
  const freeCreated = db
    .prepare("SELECT created_at FROM users WHERE org_id = ? AND created_at >= ?")
    .all(FREE_ORG_ID, sinceDay) as Array<{ created_at: string }>;
  const days: RevenueSummary["signups"] = [];
  for (let i = 29; i >= 0; i--) {
    days.push({ day: new Date(now - i * 86400000).toISOString().slice(0, 10), business: 0, free: 0 });
  }
  const idx = new Map(days.map((d, i) => [d.day, i]));
  for (const r of orgsCreated) {
    const i = idx.get(String(r.created_at).slice(0, 10));
    if (i !== undefined) days[i].business++;
  }
  for (const r of freeCreated) {
    const i = idx.get(String(r.created_at).slice(0, 10));
    if (i !== undefined) days[i].free++;
  }

  return {
    mrrUsd: Math.round(mrr * 100) / 100,
    payingOrgs: paying.length,
    personalSubscribers: personal,
    byPlan: [...byPlanMap.entries()]
      .map(([planId, v]) => ({
        planId,
        name: planId === "personal" ? "Personal" : ZINQ_PLANS[planId as PlanId]?.name || planId,
        orgs: v.orgs,
        mrrUsd: Math.round(v.mrrUsd * 100) / 100,
      }))
      .sort((a, b) => b.mrrUsd - a.mrrUsd),
    trialsEndingSoon: trials.map((t) => ({ orgId: t.id, name: t.name, planId: t.plan_id, trialEndsAt: t.trial_ends_at })),
    cancellations30d: cancels.map((c) => ({ orgId: c.id, name: c.name, at: c.updated_at })),
    signups: days,
  };
}
