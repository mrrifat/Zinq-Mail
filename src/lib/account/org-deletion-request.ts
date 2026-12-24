/**
 * The part of an organisation deletion that talks to other services:
 * cancel the Creem subscription first (so nobody is charged again), then
 * schedule the deletion and email the owners. Used by the owner's own
 * request and by platform staff.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cancelCreemSubscription } from "../cloud/creem";
import { endStorageAddons } from "../cloud/storage-addon";
import { isOrgUnderLegalHold, LEGAL_HOLD_ORG_MESSAGE } from "../mail/message-cleanup";
import { sendSystemEmail, webmailUrl } from "../mail/system-email";
import { formatEmailDate, getEmailLocaleForAddress, getEmailTranslator, getOrgEmailLocale } from "../mail/email-i18n";
import {
  ORG_DELETE_GRACE_DAYS,
  canDeleteOrg,
  cancelOrgDeletion,
  ensureOrgDeletionTable,
  getScheduledOrgDeletion,
  orgDeletionRecipients,
  purgeOrgData,
  scheduleOrgDeletion,
  type OrgDeletionRow,
} from "./org-deletion";

export type OrgDeletionResult =
  | { ok: true; row: OrgDeletionRow; emailed: number; deletedNow?: boolean }
  | { ok: false; status: number; error: string };

export async function requestOrgDeletion(
  db: DatabaseSync,
  orgId: string,
  by: { email: string; kind: "owner" | "staff"; reason?: string },
  opts?: { immediate?: boolean; removeFromMailgun?: (domain: string) => Promise<void> }
): Promise<OrgDeletionResult> {
  let already = getScheduledOrgDeletion(db, orgId);
  if (already && already.requested_kind !== "plan_ended" && !opts?.immediate) return { ok: true, row: already, emailed: 0 };

  const org = db.prepare("SELECT name, creem_subscription_id, billing_status FROM organisations WHERE id = ?").get(orgId) as
    | { name: string; creem_subscription_id: string | null; billing_status: string | null }
    | undefined;
  if (!org) return { ok: false, status: 404, error: "Organisation not found" };
  if (isOrgUnderLegalHold(db, orgId)) return { ok: false, status: 409, error: LEGAL_HOLD_ORG_MESSAGE };

  if (org.creem_subscription_id && org.billing_status !== "canceled") {
    try {
      await cancelCreemSubscription(org.creem_subscription_id);
      db.prepare("UPDATE organisations SET billing_status = 'canceled' WHERE id = ?").run(orgId);
    } catch (err) {
      console.error("[org-delete] Creem cancel failed", err);
      return {
        ok: false,
        status: 502,
        error: "We couldn't cancel the subscription, so nothing was deleted. Try again in a few minutes.",
      };
    }
  }

  try {
    await endStorageAddons(db, orgId);
  } catch (err) {
    console.error("[org-delete] Creem storage cancel failed", err);
    return {
      ok: false,
      status: 502,
      error: "We couldn't cancel the extra storage, so nothing was deleted. Try again in a few minutes.",
    };
  }

  if (opts?.immediate) {
    if (!canDeleteOrg(orgId)) return { ok: false, status: 403, error: "This organisation can't be deleted" };
    const recipients = orgDeletionRecipients(db, orgId);
    const orgLocale = getOrgEmailLocale(db, orgId);
    ensureOrgDeletionTable(db);
    const nowIso = new Date().toISOString();
    const rowId = already?.id ?? crypto.randomUUID();
    await purgeOrgData(db, orgId, opts.removeFromMailgun);
    if (already) {
      db.prepare("UPDATE org_deletions SET status = 'purged', completed_at = ? WHERE id = ?").run(nowIso, rowId);
    } else {
      db.prepare(
        `INSERT INTO org_deletions (id, org_id, org_name, status, prev_status, requested_by, requested_kind, reason, requested_at, purge_after, completed_at)
         VALUES (?, ?, ?, 'purged', 'active', ?, ?, ?, ?, ?, ?)`
      ).run(rowId, orgId, org.name, by.email, by.kind, (by.reason || "").slice(0, 500), nowIso, nowIso, nowIso);
    }
    const row = db.prepare("SELECT * FROM org_deletions WHERE id = ?").get(rowId) as OrgDeletionRow;
    let emailed = 0;
    for (const to of recipients) {
      const addrLocale = getEmailLocaleForAddress(db, to);
      const locale = addrLocale !== "en" ? addrLocale : orgLocale;
      const t = getEmailTranslator(locale);
      const sent = await sendSystemEmail({
        locale,
        to,
        subject: t("orgDeletion.deletedSubject", { name: org.name }),
        paragraphs: [
          t("orgDeletion.deletedBody", { email: by.email, name: org.name }),
          t("orgDeletion.deletedNext"),
        ],
        sentBecause: t("orgDeletion.sentBecause", { name: org.name }),
      });
      if (sent) emailed++;
    }
    return { ok: true, row, emailed, deletedNow: true };
  }

  // Someone asking for it takes the place of the one an ended plan started.
  if (already) {
    cancelOrgDeletion(db, orgId, `replaced by a request from ${by.email}`);
    already = null;
  }
  const row = scheduleOrgDeletion(db, orgId, by);
  if (opts?.removeFromMailgun) {
    const domains = db.prepare("SELECT name FROM domains WHERE org_id = ?").all(orgId) as Array<{ name: string }>;
    for (const d of domains) {
      try {
        await opts.removeFromMailgun(d.name);
      } catch (err) {
        console.warn("[org-delete] Mailgun removal failed for", d.name, err instanceof Error ? err.message : err);
      }
    }
  }
  const orgLocale = getOrgEmailLocale(db, orgId);
  let emailed = 0;
  for (const to of orgDeletionRecipients(db, orgId)) {
    const addrLocale = getEmailLocaleForAddress(db, to);
    const locale = addrLocale !== "en" ? addrLocale : orgLocale;
    const t = getEmailTranslator(locale);
    const when = formatEmailDate(new Date(row.purge_after), locale);
    const sent = await sendSystemEmail({
      locale,
      to,
      subject: t("orgDeletion.scheduledSubject", { name: org.name, date: when }),
      paragraphs: [
        by.kind === "owner"
          ? t("orgDeletion.scheduledBodyOwner", { email: by.email, name: org.name })
          : t("orgDeletion.scheduledBodyStaff", { name: org.name }),
        t("orgDeletion.scheduledNext", { date: when, days: ORG_DELETE_GRACE_DAYS }),
        by.kind === "owner"
          ? t("orgDeletion.scheduledCancelOwner")
          : t("orgDeletion.scheduledCancelStaff"),
      ],
      action: by.kind === "owner" ? { label: t("orgDeletion.action"), url: `${webmailUrl()}/admin` } : undefined,
      sentBecause: t("orgDeletion.sentBecause", { name: org.name }),
    });
    if (sent) emailed++;
  }
  return { ok: true, row, emailed };
}
