import type { DatabaseSync } from "node:sqlite";
import { isCloudEdition } from "../edition";
import { getSendingPause } from "../superadmin/sending-health";

/**
 * What an organisation may do given its billing state.
 *
 * Receiving and reading mail always keeps working, so nobody loses mail
 * because a card failed. Sending and adding mailboxes/domains stop when the
 * trial has ended without a plan, or the subscription is canceled/unpaid.
 * The platform's own organisation (org-default) is never billed.
 */

export type BillingState =
  | "exempt"
  | "trialing"
  | "trial_expired"
  | "active"
  | "past_due"
  | "canceled";

export interface OrgBillingAccess {
  state: BillingState;
  canSend: boolean;
  canGrow: boolean; // add mailboxes / domains
  trialDaysLeft: number | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  billingCycle: string | null;
  message: string | null;
}

const PLATFORM_ORG = "org-default";

const readyDbs = new WeakSet<object>();
/** Creates the billing side tables on the given connection (SQLite or Postgres). */
export function ensureBillingTables(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS org_billing (
      org_id TEXT PRIMARY KEY,
      billing_cycle TEXT,
      current_period_end TEXT,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      last_event_type TEXT,
      updated_at TEXT
    )`
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS creem_events (
      id TEXT PRIMARY KEY,
      event_type TEXT,
      received_at TEXT
    )`
  ).run();
  readyDbs.add(db);
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const v = value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * True once a trial or paid plan is over. The plan's extras (company look,
 * single sign-on settings, automatic deletion, reports) stop then; a failed
 * payment that may still go through doesn't count.
 */
export function planHasEnded(db: DatabaseSync, orgId: string): boolean {
  if (!isCloudEdition() || !orgId || orgId === PLATFORM_ORG) return false;
  const { state } = billingAccess(db, orgId);
  return state === "canceled" || state === "trial_expired";
}

const OPEN_ACCESS: OrgBillingAccess = {
  state: "exempt",
  canSend: true,
  canGrow: true,
  trialDaysLeft: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  billingCycle: null,
  message: null,
};

export function getOrgBillingAccess(db: DatabaseSync, orgId: string): OrgBillingAccess {
  if (!isCloudEdition() || !orgId || orgId === PLATFORM_ORG) return { ...OPEN_ACCESS };
  const access = billingAccess(db, orgId);
  const orgStatus = db.prepare("SELECT status FROM organisations WHERE id = ?").get(orgId) as { status?: string } | undefined;
  if (orgStatus?.status === "suspended") {
    return {
      ...access,
      canSend: false,
      canGrow: false,
      message: "This organisation is suspended, so sending is off. Incoming mail still arrives.",
    };
  }
  // Platform staff paused sending (bounces, complaints, abuse): nothing goes out.
  const pause = getSendingPause(db, orgId);
  if (pause) {
    return {
      ...access,
      canSend: false,
      message: `Sending is paused for your organisation: ${pause.reason} Incoming mail still arrives.`,
    };
  }
  return access;
}

function billingAccess(db: DatabaseSync, orgId: string): OrgBillingAccess {
  const org = db
    .prepare("SELECT billing_status, trial_ends_at FROM organisations WHERE id = ?")
    .get(orgId) as { billing_status: string | null; trial_ends_at: string | null } | undefined;
  if (!org) return { ...OPEN_ACCESS };

  ensureBillingTables(db);
  const extra = db
    .prepare(
      "SELECT billing_cycle, current_period_end, cancel_at_period_end FROM org_billing WHERE org_id = ?"
    )
    .get(orgId) as
    | { billing_cycle: string | null; current_period_end: string | null; cancel_at_period_end: number }
    | undefined;

  const base = {
    currentPeriodEnd: extra?.current_period_end || null,
    cancelAtPeriodEnd: Boolean(Number(extra?.cancel_at_period_end || 0)),
    billingCycle: extra?.billing_cycle || null,
  };
  const status = (org.billing_status || "trialing").toLowerCase();

  // A one-time year has no renewal: once it runs out, the plan has ended.
  const oneTimeEnd = base.billingCycle === "once" ? parseTime(base.currentPeriodEnd) : null;
  if (status === "active" && oneTimeEnd !== null && oneTimeEnd < Date.now()) {
    return {
      ...base,
      state: "canceled",
      canSend: false,
      canGrow: false,
      trialDaysLeft: null,
      message: "Your prepaid year has ended. Pay for another year or choose a plan to send mail again. Incoming mail is still delivered.",
    };
  }

  if (status === "active") {
    if (base.billingCycle === "once" && base.currentPeriodEnd) {
      return {
        ...base,
        state: "active",
        canSend: true,
        canGrow: true,
        trialDaysLeft: null,
        message: `Paid until ${base.currentPeriodEnd.slice(0, 10)}. It won't renew on its own.`,
      };
    }
    return {
      ...base,
      state: "active",
      canSend: true,
      canGrow: true,
      trialDaysLeft: null,
      message: base.cancelAtPeriodEnd && base.currentPeriodEnd
        ? `Your plan is set to end on ${base.currentPeriodEnd.slice(0, 10)}.`
        : null,
    };
  }
  if (status === "past_due") {
    return {
      ...base,
      state: "past_due",
      canSend: true,
      canGrow: false,
      trialDaysLeft: null,
      message: "Your last payment failed. Update your card to keep sending mail.",
    };
  }
  if (status === "canceled" || status === "expired" || status === "unpaid" || status === "paused") {
    return {
      ...base,
      state: "canceled",
      canSend: false,
      canGrow: false,
      trialDaysLeft: null,
      message: "Your subscription has ended. Choose a plan to send mail again. Incoming mail is still delivered.",
    };
  }

  // trialing
  const end = parseTime(org.trial_ends_at);
  if (end === null) {
    return { ...base, state: "trialing", canSend: true, canGrow: true, trialDaysLeft: null, message: null };
  }
  const daysLeft = Math.ceil((end - Date.now()) / 86_400_000);
  if (daysLeft <= 0) {
    return {
      ...base,
      state: "trial_expired",
      canSend: false,
      canGrow: false,
      trialDaysLeft: 0,
      message: "Your free trial has ended. Choose a plan to keep sending mail. Incoming mail is still delivered.",
    };
  }
  return {
    ...base,
    state: "trialing",
    canSend: true,
    canGrow: true,
    trialDaysLeft: daysLeft,
    message: daysLeft <= 5 ? `Your free trial ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}.` : null,
  };
}
