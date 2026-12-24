/**
 * The Terms say data of a paid plan that ended is deleted after 30 days.
 * The worker does that here, carefully: owners get an email with the date at
 * least 30 days ahead and a reminder a week before, and paying again at any
 * moment stops it. Trials, failed payments and paused plans are never touched.
 */
import type { DatabaseSync } from "node:sqlite";
import { claimedNoticeAt, deliver } from "../billing/notices";
import { getOrgBillingAccess } from "../cloud/billing-access";
import { isCloudEdition } from "../edition";
import { formatEmailDate, getEmailTranslator, getOrgEmailLocale } from "../mail/email-i18n";
import { isOrgUnderLegalHold } from "../mail/message-cleanup";
import { webmailUrl } from "../mail/system-email";
import {
  canDeleteOrg,
  cancelOrgDeletion,
  ensureOrgDeletionTable,
  getScheduledOrgDeletion,
  orgDeletionRecipients,
  scheduleOrgDeletion,
  type OrgDeletionRow,
} from "./org-deletion";

const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_DAYS = 7;
/** Owners get at least this long after the reminder, even if the worker was down for a while. */
const MIN_DAYS_AFTER_REMINDER = 5;
const PLAN_IS_BACK = "plan active again";

function toMs(value: string | null | undefined): number {
  if (!value) return NaN;
  return new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`).getTime();
}

/** True when a paid plan has really run out: cancelled or a prepaid year that is over. */
export function paidPlanEnded(db: DatabaseSync, orgId: string, now = Date.now()): boolean {
  if (!isCloudEdition() || !canDeleteOrg(orgId)) return false;
  const org = db.prepare("SELECT billing_status FROM organisations WHERE id = ?").get(orgId) as
    | { billing_status: string | null }
    | undefined;
  const access = getOrgBillingAccess(db, orgId);
  if (!org || access.state !== "canceled") return false;
  const status = (org.billing_status || "").toLowerCase();
  const prepaidOver = status === "active" && access.billingCycle === "once";
  if (status !== "canceled" && status !== "expired" && !prepaidOver) return false;
  const paidUntil = toMs(access.currentPeriodEnd);
  return !(paidUntil > now);
}

async function notify(db: DatabaseSync, row: OrgDeletionRow, kind: "erase_scheduled" | "erase_soon"): Promise<boolean> {
  const locale = getOrgEmailLocale(db, row.org_id);
  const t = getEmailTranslator(locale);
  const date = formatEmailDate(new Date(row.purge_after), locale);
  const name = row.org_name;
  return deliver(db, row.org_id, kind, row.id, orgDeletionRecipients(db, row.org_id), {
    locale,
    subject: t(kind === "erase_soon" ? "orgDeletion.planEndedSoonSubject" : "orgDeletion.planEndedSubject", { name, date }),
    paragraphs: [
      t("orgDeletion.planEndedBody", { name }),
      t("orgDeletion.planEndedNext", { date }),
      t("orgDeletion.planEndedKeep"),
    ],
    sentBecause: t("orgDeletion.sentBecause", { name }),
    action: { label: t("orgDeletion.planEndedAction"), url: `${webmailUrl()}/admin?billing=open` },
  });
}

/** Staff can stop an erasure. That counts until the organisation pays and ends again. */
function keptByStaff(db: DatabaseSync, orgId: string): boolean {
  const last = db
    .prepare(
      `SELECT reason, completed_at FROM org_deletions
       WHERE org_id = ? AND requested_kind = 'plan_ended' AND status = 'cancelled' ORDER BY requested_at DESC LIMIT 1`
    )
    .get(orgId) as { reason: string; completed_at: string } | undefined;
  if (!last || last.reason === PLAN_IS_BACK) return false;
  const paidUntil = toMs(getOrgBillingAccess(db, orgId).currentPeriodEnd);
  return !(paidUntil > toMs(last.completed_at));
}

/** Worker job (hourly): starts, reminds about and stops erasures of ended plans. */
export async function schedulePlanEndedErasures(
  db: DatabaseSync,
  now = new Date()
): Promise<{ scheduled: number; reminded: number; stopped: number }> {
  const result = { scheduled: 0, reminded: 0, stopped: 0 };
  if (!isCloudEdition()) return result;
  ensureOrgDeletionTable(db);

  const open = db
    .prepare("SELECT * FROM org_deletions WHERE status = 'scheduled' AND requested_kind = 'plan_ended'")
    .all() as OrgDeletionRow[];
  for (const row of open) {
    if (!paidPlanEnded(db, row.org_id, now.getTime())) {
      cancelOrgDeletion(db, row.org_id, PLAN_IS_BACK);
      result.stopped++;
      continue;
    }
    // Sent again here only when the first try didn't go out.
    await notify(db, row, "erase_scheduled");
    if (toMs(row.purge_after) - now.getTime() <= REMINDER_DAYS * DAY_MS && (await notify(db, row, "erase_soon"))) {
      result.reminded++;
    }
  }

  const candidates = db
    .prepare("SELECT id FROM organisations WHERE billing_status IN ('canceled', 'expired', 'active')")
    .all() as Array<{ id: string }>;
  for (const { id } of candidates) {
    if (!paidPlanEnded(db, id, now.getTime()) || getScheduledOrgDeletion(db, id)) continue;
    if (isOrgUnderLegalHold(db, id) || keptByStaff(db, id)) continue;
    const row = scheduleOrgDeletion(db, id, { email: "Zinq Mail", kind: "plan_ended", reason: "paid plan ended" }, now);
    await notify(db, row, "erase_scheduled");
    result.scheduled++;
  }
  return result;
}

/**
 * Asked right before the data is removed. Says no unless the plan is still
 * over and the owners really got both emails, the first one 30 days ago.
 */
export function mayErasePlanEnded(db: DatabaseSync, row: OrgDeletionRow, now: Date): boolean {
  if (!paidPlanEnded(db, row.org_id, now.getTime())) return false;
  const told = toMs(claimedNoticeAt(db, row.org_id, "erase_scheduled", row.id));
  const reminded = toMs(claimedNoticeAt(db, row.org_id, "erase_soon", row.id));
  return (
    told <= now.getTime() - (30 * DAY_MS - DAY_MS / 24) && reminded <= now.getTime() - MIN_DAYS_AFTER_REMINDER * DAY_MS
  );
}
