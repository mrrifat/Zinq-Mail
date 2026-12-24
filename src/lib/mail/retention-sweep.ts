import type { DatabaseSync } from "node:sqlite";
import { recordAuditEvent } from "@ee/audit";
import { getRetentionPolicy } from "@ee/retention";
import { deleteBlob } from "../account/deletion";
import { getOrgEnterpriseStatus } from "../ee-guard";
import { deleteMessageForever, isMailboxUnderLegalHold } from "./message-cleanup";
import { notifyMailboxChange } from "./imap-store";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Most emails removed for one organisation per run; the next run continues. */
export const RETENTION_BATCH = 500;

// Drafts are unfinished work, not kept mail. Message times are stored both as
// "YYYY-MM-DD HH:MM:SS" and ISO, so each form is compared with its own cutoff.
const EXPIRED = `u.org_id = ? AND m.folder <> 'drafts'
  AND ((m.created_at NOT LIKE '%T%' AND m.created_at < ?) OR (m.created_at LIKE '%T%' AND m.created_at < ?))`;

function cutoffs(retainDays: number, now: number): [string, string] {
  const iso = new Date(now - retainDays * DAY_MS).toISOString();
  return [iso.replace("T", " ").slice(0, 19), iso];
}

interface ExpiringMailbox {
  id: string;
  n: number;
}

/** Mailboxes with mail older than the limit, without the ones on legal hold. */
function expiringMailboxes(db: DatabaseSync, orgId: string, retainDays: number, now: number): ExpiringMailbox[] {
  const rows = db
    .prepare(`SELECT u.id, COUNT(*) AS n FROM messages m JOIN users u ON u.id = m.user_id WHERE ${EXPIRED} GROUP BY u.id`)
    .all(orgId, ...cutoffs(retainDays, now)) as unknown as ExpiringMailbox[];
  return rows.filter((row) => !isMailboxUnderLegalHold(db, row.id));
}

/** How many emails a retention limit would delete right away. */
export function countExpiredMail(db: DatabaseSync, orgId: string, retainDays: number, now = Date.now()): number {
  return expiringMailboxes(db, orgId, retainDays, now).reduce((sum, row) => sum + Number(row.n), 0);
}

/** Worker job: deletes mail older than the limit where an owner turned that on. */
export async function runRetentionSweep(db: DatabaseSync, now = Date.now()): Promise<number> {
  const orgs = db.prepare("SELECT org_id FROM retention_policies WHERE auto_delete = 1").all() as Array<{ org_id: string }>;
  let total = 0;
  for (const { org_id: orgId } of orgs) {
    const ee = getOrgEnterpriseStatus(orgId);
    if (!ee.active || !ee.features.retentionHold) continue;
    const { retain_days: retainDays } = getRetentionPolicy(db, orgId);
    let left = RETENTION_BATCH;
    for (const mailbox of expiringMailboxes(db, orgId, retainDays, now)) {
      if (left <= 0) break;
      const due = db
        .prepare(
          `SELECT m.id, m.folder FROM messages m JOIN users u ON u.id = m.user_id
           WHERE ${EXPIRED} AND m.user_id = ? ORDER BY m.created_at LIMIT ?`
        )
        .all(orgId, ...cutoffs(retainDays, now), mailbox.id, left) as Array<{ id: string; folder: string }>;
      const folders = new Set<string>();
      for (const message of due) {
        if (!(await deleteMessageForever(db, { delete: deleteBlob }, message.id, mailbox.id))) continue;
        folders.add(message.folder);
        left--;
      }
      for (const folder of folders) notifyMailboxChange(mailbox.id, folder);
    }
    const deleted = RETENTION_BATCH - left;
    if (deleted > 0) {
      total += deleted;
      recordAuditEvent(db, {
        orgId,
        actorEmail: "Zinq Mail",
        action: "retention.deleted",
        target: `${deleted} emails`,
        metadata: { count: deleted, retainDays },
      });
    }
  }
  return total;
}
