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
import { formatEmailDate, getEmailTranslator, getOrgEmailLocale, getUserEmailLocale } from "../mail/email-i18n";
import type { Locale } from "../../i18n/locales";

export type NoticeKind =
  | "trial_ends_soon"
  | "trial_ended"
  | "payment_failed"
  | "once_ends_14d"
  | "once_ends_3d"
  | "canceled"
  | "personal_activated"
  | "org_activated"
  | "erase_scheduled"
  | "erase_soon";

type OrgNoticeKind = Exclude<NoticeKind, "personal_activated" | "org_activated" | "erase_scheduled" | "erase_soon">;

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

/** When a notice went out, or null when it hasn't. */
export function claimedNoticeAt(db: DatabaseSync, subjectId: string, kind: NoticeKind, periodKey: string): string | null {
  ensureNoticeTable(db);
  const row = db
    .prepare("SELECT sent_at FROM billing_notices WHERE subject_id = ? AND kind = ? AND period_key = ?")
    .get(subjectId, kind, periodKey || "-") as { sent_at: string } | undefined;
  return row?.sent_at ?? null;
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

function niceDate(ms: number, locale: Locale): string {
  return formatEmailDate(ms, locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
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

function orgName(db: DatabaseSync, orgId: string, locale: Locale = "en"): string {
  const r = db.prepare("SELECT name FROM organisations WHERE id = ?").get(orgId) as { name: string } | undefined;
  return r?.name || getEmailTranslator(locale)("billing.yourOrg");
}

const billingUrl = () => `${webmailUrl()}/admin?billing=open`;

function orgEmail(kind: OrgNoticeKind, name: string, dateMs: number | null, locale: Locale = "en"): Omit<SystemEmail, "to"> {
  const t = getEmailTranslator(locale);
  const d = dateMs ? niceDate(dateMs, locale) : "";
  const sentBecause = t("billing.orgSentBecause", { name });
  switch (kind) {
    case "trial_ends_soon":
      return {
        locale,
        subject: t("billing.trialEndsSoonSubject", { date: d }),
        paragraphs: [
          t("billing.trialEndsSoonBody", { name, date: d }),
          t("billing.trialEndsSoonNext"),
        ],
        action: { label: t("billing.choosePlan"), url: billingUrl() },
        sentBecause,
      };
    case "trial_ended":
      return {
        locale,
        subject: t("billing.trialEndedSubject"),
        paragraphs: [
          t("billing.trialEndedBody", { name }),
          t("billing.trialEndedNext"),
        ],
        action: { label: t("billing.choosePlan"), url: billingUrl() },
        sentBecause,
      };
    case "payment_failed":
      return {
        locale,
        subject: t("billing.paymentFailedSubject"),
        paragraphs: [
          t("billing.paymentFailedBody", { name }),
          t("billing.paymentFailedNext"),
        ],
        action: { label: t("billing.updatePayment"), url: billingUrl() },
        sentBecause,
      };
    case "once_ends_14d":
    case "once_ends_3d":
      return {
        locale,
        subject: t("billing.onceEndsSubject", { date: d }),
        paragraphs: [
          t("billing.onceEndsBody", { name, date: d }),
          t("billing.onceEndsNext"),
        ],
        action: { label: t("billing.renew"), url: billingUrl() },
        sentBecause,
      };
    case "canceled":
      return {
        locale,
        subject: t("billing.canceledSubject"),
        paragraphs: d
          ? [
              t("billing.canceledBodyUntil", { name, date: d }),
              t("billing.canceledNextUntil"),
            ]
          : [
              t("billing.canceledBodyNow", { name }),
              t("billing.canceledNextNow"),
            ],
        action: { label: t("billing.openBilling"), url: billingUrl() },
        sentBecause,
      };
  }
}

function storageLabel(bytes: number): string {
  return bytes >= 1024 ** 4 ? `${bytes / 1024 ** 4} TB` : `${bytes / 1024 ** 3} GB`;
}

function orgUpgradeEmail(db: DatabaseSync, orgId: string, planId: PlanId, locale: Locale = "en"): Omit<SystemEmail, "to"> {
  const t = getEmailTranslator(locale);
  const name = orgName(db, orgId, locale);
  const plan = ZINQ_PLANS[planId];
  const mailboxes = plan.maxMailboxes < 0 ? t("billing.unlimitedMailboxes") : t("billing.upToMailboxes", { count: plan.maxMailboxes });
  const domains = plan.maxDomains < 0 ? t("billing.unlimitedDomains") : plan.maxDomains === 1 ? t("billing.oneDomain") : t("billing.manyDomains", { count: plan.maxDomains });
  return {
    locale,
    subject: t("billing.orgActiveSubject", { planName: plan.name }),
    paragraphs: [
      t("billing.orgActiveBody", { planName: plan.name, name }),
      t("billing.orgActiveLimits", { storage: storageLabel(plan.pooledStorageBytes), mailboxes, domains }),
    ],
    action: { label: t("billing.openAdminConsole"), url: billingUrl() },
    footnote: t("billing.creemReceiptFootnote"),
    sentBecause: t("billing.orgActiveSentBecause", { planName: plan.name, name }),
  };
}

function personalEmail(kind: "personal_activated" | "payment_failed" | "canceled", dateMs: number | null, locale: Locale = "en"): Omit<SystemEmail, "to"> {
  const t = getEmailTranslator(locale);
  // Payment and cancelling for Personal live on this page.
  const planUrl = `${webmailUrl()}/settings?tab=addresses`;
  if (kind === "personal_activated") {
    return {
      locale,
      subject: t("billing.personalActiveSubject"),
      paragraphs: [
        t("billing.personalActiveBody"),
        t("billing.personalActiveNow"),
      ],
      bullets: [
        t("billing.personalGetStorage"),
        t("billing.personalGetAddresses"),
        t("billing.personalGetAliases"),
        t("billing.personalGetAttachments"),
        t("billing.personalGetFooter"),
        t("billing.personalGetSupport"),
      ],
      action: { label: t("billing.personalActiveAction"), url: `${planUrl}&personal=success` },
      footnote: t("billing.creemReceiptFootnote"),
      sentBecause: t("billing.personalActiveSentBecause"),
    };
  }
  if (kind === "payment_failed") {
    return {
      locale,
      subject: t("billing.personalFailedSubject"),
      paragraphs: [
        t("billing.personalFailedBody"),
        t("billing.personalFailedKeep"),
      ],
      action: { label: t("billing.updatePayment"), url: planUrl },
      sentBecause: t("billing.personalSentBecause"),
    };
  }
  return {
    locale,
    subject: t("billing.personalCanceledSubject"),
    paragraphs: dateMs && dateMs > Date.now()
      ? [t("billing.personalCanceledUntil", { date: niceDate(dateMs, locale) })]
      : [t("billing.personalCanceledNow")],
    action: { label: t("billing.accountSettings"), url: planUrl },
    sentBecause: t("billing.personalSentBecause"),
  };
}

export async function deliver(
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
    const locale = getUserEmailLocale(db, ref.userId);
    if (ref.activated) return deliver(db, ref.userId, "personal_activated", key, [to], personalEmail("personal_activated", null, locale));
    if (failed) return deliver(db, ref.userId, "payment_failed", `${key}:${ref.periodEnd || ""}`, [to], personalEmail("payment_failed", periodMs, locale));
    if (cancelled) return deliver(db, ref.userId, "canceled", key, [to], personalEmail("canceled", periodMs, locale));
    return false;
  }
  if (!ref.orgId || ref.orgId === FREE_ORG_ID) return false;
  const locale = getOrgEmailLocale(db, ref.orgId);
  const name = orgName(db, ref.orgId, locale);
  const to = orgBillingRecipients(db, ref.orgId);
  if (ref.activated && ref.planId) return deliver(db, ref.orgId, "org_activated", `${key}:${ref.planId}`, to, orgUpgradeEmail(db, ref.orgId, ref.planId, locale));
  if (failed) return deliver(db, ref.orgId, "payment_failed", `${key}:${ref.periodEnd || ""}`, to, orgEmail("payment_failed", name, periodMs, locale));
  if (cancelled) return deliver(db, ref.orgId, "canceled", key, to, orgEmail("canceled", name, periodMs, locale));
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
    if (await deliver(db, org.id, kind, org.trial_ends_at, orgBillingRecipients(db, org.id), orgEmail(kind, org.name, end, getOrgEmailLocale(db, org.id)))) sent++;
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
    if (await deliver(db, org.id, kind, org.current_period_end, orgBillingRecipients(db, org.id), orgEmail(kind, org.name, end, getOrgEmailLocale(db, org.id)))) sent++;
  }
  return { sent };
}
