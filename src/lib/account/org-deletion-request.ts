/**
 * The part of an organisation deletion that talks to other services:
 * cancel the Creem subscription first (so nobody is charged again), then
 * schedule the deletion and email the owners. Used by the owner's own
 * request and by platform staff.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cancelCreemSubscription } from "../cloud/creem";
import { sendSystemEmail, webmailUrl } from "../mail/system-email";
import {
  ORG_DELETE_GRACE_DAYS,
  canDeleteOrg,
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
  const already = getScheduledOrgDeletion(db, orgId);
  if (already && !opts?.immediate) return { ok: true, row: already, emailed: 0 };

  const org = db.prepare("SELECT name, creem_subscription_id, billing_status FROM organisations WHERE id = ?").get(orgId) as
    | { name: string; creem_subscription_id: string | null; billing_status: string | null }
    | undefined;
  if (!org) return { ok: false, status: 404, error: "Organisation not found" };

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

  if (opts?.immediate) {
    if (!canDeleteOrg(orgId)) return { ok: false, status: 403, error: "This organisation can't be deleted" };
    const recipients = orgDeletionRecipients(db, orgId);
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
      const sent = await sendSystemEmail({
        to,
        subject: `${org.name} has been deleted`,
        paragraphs: [
          `${by.email} deleted the organisation ${org.name} on Zinq Mail.`,
          "Every mailbox, message, and domain has been permanently removed, and any subscription has been cancelled.",
        ],
      });
      if (sent) emailed++;
    }
    return { ok: true, row, emailed, deletedNow: true };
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
  const when = new Date(row.purge_after).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  let emailed = 0;
  for (const to of orgDeletionRecipients(db, orgId)) {
    const sent = await sendSystemEmail({
      to,
      subject: `${org.name} will be deleted on ${when}`,
      paragraphs: [
        by.kind === "owner"
          ? `${by.email} asked us to delete the organisation ${org.name} on Zinq Mail.`
          : `Zinq Mail support has scheduled the organisation ${org.name} for deletion.`,
        `Sending is switched off now. Incoming mail still arrives and everyone can still sign in to export their mail. On ${when} (${ORG_DELETE_GRACE_DAYS} days from now) we'll permanently delete every mailbox, message and domain.`,
        by.kind === "owner"
          ? "Changed your mind? An owner can cancel from Admin > Settings before then."
          : "If you think this is a mistake, reply to support@zinqmail.com before then.",
      ],
      action: by.kind === "owner" ? { label: "Open Admin settings", url: `${webmailUrl()}/admin` } : undefined,
    });
    if (sent) emailed++;
  }
  return { ok: true, row, emailed };
}
