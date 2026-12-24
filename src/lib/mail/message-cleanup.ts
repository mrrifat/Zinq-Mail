import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";
import type { BlobStorage } from "../storage/blob";
import { getEnterpriseStatus } from "@ee/index";
import { getRetentionPolicy } from "@ee/retention";
import { isCloudEdition } from "../edition";
import { findWritableMessage } from "./message-access";

export function isMailboxUnderLegalHold(
  db: DatabaseSync,
  userId: string
): boolean {
  const user = db
    .prepare("SELECT email, org_id FROM users WHERE id = ?")
    .get(userId) as { email: string; org_id: string } | undefined;
  if (!user) return false;

  const orgId = user.org_id || "org-default";
  const org = db
    .prepare("SELECT plan_id FROM organisations WHERE id = ?")
    .get(orgId) as { plan_id?: string } | undefined;

  const ee = getEnterpriseStatus({ cloudPlanId: org?.plan_id });
  if (!ee.active || !ee.features.retentionHold) return false;

  const policy = getRetentionPolicy(db, orgId);
  if (!policy.legal_hold_enabled) return false;
  if (policy.legal_hold_emails.length === 0) return true;
  return policy.legal_hold_emails.includes(user.email.toLowerCase());
}

export const LEGAL_HOLD_MAILBOX_MESSAGE =
  "This mailbox is on legal hold, so it can't be deleted. Suspend it instead, or lift the hold first.";
export const LEGAL_HOLD_ORG_MESSAGE =
  "A legal hold is on, so this organisation can't be deleted. Lift the hold in Admin > Enterprise first.";

/**
 * True while an organisation keeps any mailbox on legal hold. Reads the saved
 * switch itself, not the plan: a plan that ended must not end the hold.
 */
export function isOrgUnderLegalHold(db: DatabaseSync, orgId: string): boolean {
  return getRetentionPolicy(db, orgId).legal_hold_enabled;
}

export async function permanentlyDeleteMessage(
  db: DatabaseSync,
  blob: BlobStorage,
  messageId: string,
  actorUserId: string
): Promise<{ deleted: boolean; reason?: string }> {
  // Shared-inbox mail is deletable only by current members (not by whoever it
  // is stored under); personal mail only by its own mailbox.
  const access = findWritableMessage(db, messageId, actorUserId);
  if (!access.ok) return { deleted: false, reason: access.error };
  const userId = access.msg.user_id;

  if (isMailboxUnderLegalHold(db, userId)) {
    return {
      deleted: false,
      reason: "Message cannot be permanently deleted while Legal Hold is active.",
    };
  }

  const deleted = await deleteMessageForever(db, blob, messageId, userId);
  return deleted ? { deleted: true } : { deleted: false, reason: "Message not found" };
}

/**
 * Removes one message with its files and gives the space back. The caller
 * has already checked who may do this and that no legal hold is in the way.
 */
export async function deleteMessageForever(
  db: DatabaseSync,
  blob: Pick<BlobStorage, "delete">,
  messageId: string,
  userId: string
): Promise<boolean> {
  const msg = db
    .prepare(
      `SELECT id, text_body, html_body, raw_storage_key
       FROM messages WHERE id = ? AND user_id = ?`
    )
    .get(messageId, userId) as
    | {
        id: string;
        text_body: string;
        html_body: string;
        raw_storage_key: string;
      }
    | undefined;

  if (!msg) return false;

  const attachments = db
    .prepare("SELECT size, storage_key FROM attachments WHERE message_id = ?")
    .all(msg.id) as Array<{ size: number; storage_key: string }>;

  let freedBytes =
    Buffer.byteLength(msg.text_body || "", "utf8") +
    Buffer.byteLength(msg.html_body || "", "utf8");

  for (const att of attachments) {
    freedBytes += att.size || 0;
  }
  await Promise.all(attachments.filter((att) => att.storage_key).map((att) => blob.delete(att.storage_key)));

  // One received email can sit in several mailboxes and share its original.
  const original = msg.raw_storage_key;
  if (original && !db.prepare("SELECT 1 AS x FROM messages WHERE raw_storage_key = ? AND id <> ? LIMIT 1").get(original, msg.id)) {
    await blob.delete(original);
  }

  db.prepare("DELETE FROM messages WHERE id = ? AND user_id = ?").run(
    msg.id,
    userId
  );

  if (freedBytes > 0) {
    // Two-argument MAX() is SQLite-only (Postgres has GREATEST), so this
    // stays portable with CASE; it used to fail every "Delete forever" on Postgres.
    db.prepare(
      `UPDATE users
       SET storage_used_bytes = CASE WHEN storage_used_bytes > ? THEN storage_used_bytes - ? ELSE 0 END
       WHERE id = ?`
    ).run(freedBytes, freedBytes, userId);
  }

  return true;
}

export function hasStorageCapacity(
  db: DatabaseSync,
  userId: string,
  incomingBytes: number
): { ok: boolean; reason?: string } {
  const user = db
    .prepare(
      "SELECT org_id, storage_used_bytes, storage_quota_bytes FROM users WHERE id = ?"
    )
    .get(userId) as
    | {
        org_id: string;
        storage_used_bytes: number;
        storage_quota_bytes: number;
      }
    | undefined;
  if (!user) return { ok: false, reason: "Mailbox not found" };

  if (
    user.storage_quota_bytes > 0 &&
    user.storage_used_bytes + incomingBytes > user.storage_quota_bytes
  ) {
    return { ok: false, reason: "Mailbox storage quota exceeded" };
  }

  if (isCloudEdition()) {
    const org = db
      .prepare("SELECT pooled_quota_bytes FROM organisations WHERE id = ?")
      .get(user.org_id || "org-default") as
      | { pooled_quota_bytes: number }
      | undefined;
    // The shared Zinq Free org has no pool: each free/personal user has
    // their own quota (checked above), or every free user would share 1 GB.
    if (org && org.pooled_quota_bytes > 0 && user.org_id !== FREE_ORG_ID) {
      const used = (
        db
          .prepare(
            "SELECT COALESCE(SUM(storage_used_bytes), 0) as total FROM users WHERE org_id = ?"
          )
          .get(user.org_id || "org-default") as { total: number }
      ).total;
      if (used + incomingBytes > org.pooled_quota_bytes) {
        return { ok: false, reason: "Organisation pooled storage quota exceeded" };
      }
    }
  }

  return { ok: true };
}
