/**
 * Billing emails: Personal and organisation plan welcomes, trial ending/ended,
 * payment failed, one-time year ending, cancellation confirmed. Each is sent once per event: `billing_notices`
 * has one row per (subject, kind, period key), claimed before sending, so
 * webhook retries, worker restarts and repeated sweeps never double-send.
 *
 * Renewal receipts are not sent here: Creem, as the merchant of record,
 * already emails a receipt for every payment.
 *
 * Organisations get them at the billing contact (`org_contacts`), falling
 * back to active owners. Personal subscribers get them at their recovery
 * email, or their mailbox when they have none.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";
import { getOrgContact } from "../cloud/signup-verify";
import { ZINQ_PLANS, type PlanId } from "../cloud/plans";
import { ensureBillingTables } from "../cloud/billing-access";
import { getUserPreferences } from "../settings/preferences";
import { sendSystemEmail, webmailUrl, type SystemEmail } from "../mail/system-email";

export type NoticeKind =
  | "trial_ends_soon"
  | "trial_ended"
  | "payment_failed"
  | "once_ends_14d"
  | "once_ends_3d"
  | "canceled"
  | "personal_activated"
  | "org_activated";

type OrgNoticeKind = Exclude<NoticeKind, "personal_activated" | "org_activated">;

const DAY = 24 * 60 * 60 * 1000;
const ensured = new WeakSet<object>();

export function ensureNoticeTable(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`CREATE TABLE IF NOT EXISTS billing_notices (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    period_key TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    UNIQUE (subject_id, kind, period_key)
  )`);
  ensured.add(db);
}

/** True when this caller won the right to send this notice. */
export function claimNotice(db: DatabaseSync, subjectId: string, kind: NoticeKind, periodKey: string): boolean {
  ensureNoticeTable(db);
  const res = db
    .prepare(
      "INSERT INTO billing_notices (id, subject_id, kind, period_key, sent_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (subject_id, kind, period_key) DO NOTHING"
    )
    .run(crypto.randomUUID(), subjectId, kind, periodKey || "-", new Date().toISOString());
  return Number(res.changes) > 0;
}

function releaseNotice(db: DatabaseSync, subjectId: string, kind: NoticeKind, periodKey: string) {
  db.prepare("DELETE FROM billing_notices WHERE subject_id = ? AND kind = ? AND period_key = ?").run(
    subjectId,
    kind,
    periodKey || "-"
  );
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const v = value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function niceDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function orgBillingRecipients(db: DatabaseSync, orgId: string): string[] {
  const contact = getOrgContact(db, orgId);
  if (contact) return [contact];
  const owners = db
    .prepare("SELECT email FROM users WHERE org_id = ? AND role = 'owner' AND status = 'active' ORDER BY created_at")
    .all(orgId) as Array<{ email: string }>;
  return owners.map((o) => o.email);
}

function personalRecipient(db: DatabaseSync, userId: string): string | null {
  const u = db.prepare("SELECT email, status FROM users WHERE id = ?").get(userId) as
    | { email: string; status: string }
    | undefined;
  if (!u) return null;
  const recovery = (getUserPreferences(db, userId).recoveryEmail || "").trim();
  return recovery || u.email;
}

function orgName(db: DatabaseSync, orgId: string): string {
  const r = db.prepare("SELECT name FROM organisations WHERE id = ?").get(orgId) as { name: string } | undefined;
  return r?.name || "your organisation";
}

const billingUrl = () => `${webmailUrl()}/admin?billing=open`;

function orgEmail(kind: OrgNoticeKind, name: string, dateMs: number | null): Omit<SystemEmail, "to"> {
  const d = dateMs ? niceDate(dateMs) : "";
  switch (kind) {
    case "trial_ends_soon":
      return {
        subject: `Your Zinq Mail trial ends on ${d}`,
        paragraphs: [
          `The free trial for ${name} ends on ${d}.`,
          "Choose a plan before then to keep sending mail. Incoming mail keeps arriving either way.",
        ],
        action: { label: "Choose a plan", url: billingUrl() },
      };
    case "trial_ended":
      return {
        subject: "Your Zinq Mail trial has ended",
        paragraphs: [
          `The free trial for ${name} has ended, so sending is paused.`,
          "Incoming mail is still delivered. Choose a plan to send again.",
        ],
        action: { label: "Choose a plan", url: billingUrl() },
      };
    case "payment_failed":
      return {
        subject: "Your Zinq Mail payment didn't go through",
        paragraphs: [
          `We couldn't take the payment for ${name}.`,
          "Update your card to keep your plan. We'll try again over the next few days.",
        ],
        action: { label: "Update payment details", url: billingUrl() },
      };
    case "once_ends_14d":
    case "once_ends_3d":
      return {
        subject: `Your Zinq Mail year ends on ${d}`,
        paragraphs: [
          `The year you paid for ${name} ends on ${d}. It doesn't renew by itself.`,
          "Pay for another year, or switch to a monthly or yearly subscription, to keep sending mail after that date.",
        ],
        action: { label: "Renew", url: billingUrl() },
      };
    case "canceled":
      return {
        subject: "Your Zinq Mail subscription is cancelled",
        paragraphs: d
          ? [
              `The subscription for ${name} is cancelled. You keep full access until ${d}.`,
              "After that, sending stops. Incoming mail keeps arriving, and you can subscribe again at any time.",
            ]
          : [
              `The subscription for ${name} is cancelled.`,
              "Sending has stopped. Incoming mail keeps arriving, and you can subscribe again at any time.",
            ],
        action: { label: "Billing", url: billingUrl() },
      };
  }
}

function storageLabel(bytes: number): string {
  return bytes >= 1024 ** 4 ? `${bytes / 1024 ** 4} TB` : `${bytes / 1024 ** 3} GB`;
}

function orgUpgradeEmail(db: DatabaseSync, orgId: string, planId: PlanId): Omit<SystemEmail, "to"> {
  const name = orgName(db, orgId);
  const plan = ZINQ_PLANS[planId];
  const mailboxes = plan.maxMailboxes < 0 ? "unlimited mailboxes" : `up to ${plan.maxMailboxes} mailboxes`;
  const domains = plan.maxDomains < 0 ? "unlimited domains" : `${plan.maxDomains} ${plan.maxDomains === 1 ? "domain" : "domains"}`;
  return {
    subject: `Your Zinq ${plan.name} plan is active`,
    paragraphs: [
      `The ${plan.name} plan for ${name} is now active. Your mailboxes, mail, domains and sign-in details are unchanged.`,
      `Your organisation now has ${storageLabel(plan.pooledStorageBytes)} of pooled storage, ${mailboxes} and ${domains}.`,
    ],
    action: { label: "Open your admin console", url: billingUrl() },
    footnote: "Your payment receipt comes separately from Creem, our payment partner.",
    sentBecause: `You got this because the ${plan.name} plan became active for ${name}.`,
  };
}

function personalEmail(kind: "personal_activated" | "payment_failed" | "canceled", dateMs: number | null): Omit<SystemEmail, "to"> {
  const url = `${webmailUrl()}/`;
  if (kind === "personal_activated") {
    return {
      subject: "Welcome to Zinq Personal",
      paragraphs: [
        "Your $2/month Zinq Personal plan is now active. Your mail, contacts, calendar and password are unchanged.",
        "You now have 10 GB storage, both free-domain addresses in one inbox, up to 5 extra aliases, 20 throwaway addresses, tagged addresses, a booking page, 25 MB attachments, mail apps (IMAP/SMTP), no Zinq footer and priority support.",
      ],
      action: { label: "Explore your new features", url: `${url}settings?tab=addresses&personal=success` },
      footnote: "Your payment receipt comes separately from Creem, our payment partner.",
      sentBecause: "You got this because your Zinq Personal plan became active.",
    };
  }
  if (kind === "payment_failed") {
    return {
      subject: "Your Zinq Personal payment didn't go through",
      paragraphs: [
        "We couldn't take the $2 payment for Zinq Personal.",
        "Update your card to keep 10 GB, mail apps and your extra addresses.",
      ],
      action: { label: "Update payment details", url },
    };
  }
  return {
    subject: "Zinq Personal is cancelled",
    paragraphs: dateMs && dateMs > Date.now()
      ? [`Zinq Personal is cancelled. You keep it until ${niceDate(dateMs)}, then your account moves to Zinq Free.`]
      : ["Zinq Personal is cancelled and your account is back on Zinq Free. Your mail and addresses stay."],
    action: { label: "Account settings", url },
  };
}

async function deliver(
  db: DatabaseSync,
  subjectId: string,
  kind: NoticeKind,
  periodKey: string,
  to: string[],
  mail: Omit<SystemEmail, "to">
): Promise<boolean> {
  if (to.length === 0) return false;
  if (!claimNotice(db, subjectId, kind, periodKey)) return false;
  let sent = false;
  for (const addr of to) sent = (await sendSystemEmail({ ...mail, to: addr })) || sent;
  // Nothing went out: let the next sweep or webhook retry try again.
  if (!sent) releaseNotice(db, subjectId, kind, periodKey);
  return sent;
}

/** Emails that follow a Creem webhook. Call after handleCreemWebhookEvent. */
export async function sendWebhookBillingNotice(
  db: DatabaseSync,
  eventType: string,
  ref: { orgId?: string; userId?: string; subscriptionId?: string; periodEnd?: string | null; activated?: boolean; planId?: PlanId }
): Promise<boolean> {
  const periodMs = parseTime(ref.periodEnd || null);
  const key = ref.subscriptionId || ref.periodEnd || new Date().toISOString().slice(0, 10);
  const failed = eventType === "subscription.past_due" || eventType === "subscription.unpaid";
  const cancelled = eventType === "subscription.scheduled_cancel" || eventType === "subscription.canceled";

  if (ref.userId) {
    const to = personalRecipient(db, ref.userId);
    if (!to) return false;
    if (ref.activated) return deliver(db, ref.userId, "personal_activated", key, [to], personalEmail("personal_activated", null));
    if (failed) return deliver(db, ref.userId, "payment_failed", `${key}:${ref.periodEnd || ""}`, [to], personalEmail("payment_failed", periodMs));
    if (cancelled) return deliver(db, ref.userId, "canceled", key, [to], personalEmail("canceled", periodMs));
    return false;
  }
  if (!ref.orgId || ref.orgId === FREE_ORG_ID) return false;
  const name = orgName(db, ref.orgId);
  const to = orgBillingRecipients(db, ref.orgId);
  if (ref.activated && ref.planId) return deliver(db, ref.orgId, "org_activated", `${key}:${ref.planId}`, to, orgUpgradeEmail(db, ref.orgId, ref.planId));
  if (failed) return deliver(db, ref.orgId, "payment_failed", `${key}:${ref.periodEnd || ""}`, to, orgEmail("payment_failed", name, periodMs));
  if (cancelled) return deliver(db, ref.orgId, "canceled", key, to, orgEmail("canceled", name, periodMs));
  return false;
}

/**
 * Date-based notices for every organisation. Safe to run as often as you
 * like (the worker runs it hourly): each notice is claimed once.
 */
export async function runBillingNoticeSweep(db: DatabaseSync, now = Date.now()): Promise<{ sent: number }> {
  ensureBillingTables(db);
  let sent = 0;

  const trials = db
    .prepare("SELECT id, name, trial_ends_at FROM organisations WHERE billing_status = 'trialing' AND trial_ends_at <> '' AND id <> ?")
    .all(FREE_ORG_ID) as Array<{ id: string; name: string; trial_ends_at: string }>;
  for (const org of trials) {
    const end = parseTime(org.trial_ends_at);
    if (end === null) continue;
    const left = end - now;
    let kind: OrgNoticeKind | null = null;
    if (left > 0 && left <= 3 * DAY) kind = "trial_ends_soon";
    else if (left <= 0 && left > -7 * DAY) kind = "trial_ended";
    if (!kind) continue;
    if (await deliver(db, org.id, kind, org.trial_ends_at, orgBillingRecipients(db, org.id), orgEmail(kind, org.name, end))) sent++;
  }

  const once = db
    .prepare(
      `SELECT o.id, o.name, b.current_period_end FROM org_billing b JOIN organisations o ON o.id = b.org_id
       WHERE b.billing_cycle = 'once' AND o.billing_status = 'active' AND b.current_period_end IS NOT NULL`
    )
    .all() as Array<{ id: string; name: string; current_period_end: string }>;
  for (const org of once) {
    const end = parseTime(org.current_period_end);
    if (end === null) continue;
    const left = end - now;
    let kind: OrgNoticeKind | null = null;
    if (left > 0 && left <= 3 * DAY) kind = "once_ends_3d";
    else if (left > 3 * DAY && left <= 14 * DAY) kind = "once_ends_14d";
    if (!kind) continue;
    if (await deliver(db, org.id, kind, org.current_period_end, orgBillingRecipients(db, org.id), orgEmail(kind, org.name, end))) sent++;
  }
  return { sent };
}
