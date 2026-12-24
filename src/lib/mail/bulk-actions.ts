import type { DatabaseSync } from "node:sqlite";
import type { BlobStorage } from "../storage/blob";
import { inboxTabSql, type InboxTab } from "./inbox-tabs";
import { ensureUnsubscribeTables } from "./unsubscribe";
import { isMailboxUnderLegalHold, permanentlyDeleteMessage } from "./message-cleanup";
import { notifyMailboxChange } from "./imap-store";

/** Folders "Mark all as read" works on. */
export const MARK_ALL_FOLDERS = ["inbox", "archive", "spam", "trash", "snoozed", "all", "starred"] as const;
export type MarkAllFolder = (typeof MARK_ALL_FOLDERS)[number];

/**
 * Marks every unread message in one of the person's own folders (or one of
 * their labels) as read. Only their own mailbox: never shared-inbox mail.
 * `tab` limits the inbox to one inbox tab (Primary, Updates, Newsletters).
 */
export function markAllRead(
  db: DatabaseSync,
  userId: string,
  scope: { folder?: MarkAllFolder; labelId?: string; tab?: InboxTab }
): number {
  const conditions = ["m.user_id = ?", "COALESCE(m.shared_alias_id, '') = ''", "m.is_read = 0"];
  const params: string[] = [userId];

  if (scope.labelId) {
    conditions.push(
      "EXISTS (SELECT 1 FROM message_labels ml JOIN labels l ON l.id = ml.label_id WHERE ml.message_id = m.id AND ml.label_id = ? AND l.user_id = ?)"
    );
    params.push(scope.labelId, userId);
    conditions.push("m.folder NOT IN ('trash', 'spam')");
  } else {
    const folder = scope.folder || "inbox";
    if (folder === "all") {
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else if (folder === "starred") {
      conditions.push("m.is_starred = 1", "m.folder NOT IN ('trash', 'spam')");
    } else {
      conditions.push("m.folder = ?");
      params.push(folder);
      if (folder === "inbox" && scope.tab) {
        ensureUnsubscribeTables(db);
        conditions.push(`(${inboxTabSql()}) = ?`);
        params.push(scope.tab);
      }
    }
  }

  // UPDATE ... WHERE id IN (SELECT ...) keeps the alias "m" usable for the
  // shared tab rule on both SQLite and Postgres.
  const result = db
    .prepare(
      `UPDATE messages SET is_read = 1
       WHERE id IN (SELECT m.id FROM messages m WHERE ${conditions.join(" AND ")})`
    )
    .run(...params);
  const changed = Number(result.changes || 0);
  if (changed > 0) notifyMailboxChange(userId, scope.labelId ? "inbox" : scope.folder || "inbox");
  return changed;
}

/** Most messages one "Empty" call removes; the webmail calls again until nothing is left. */
export const EMPTY_FOLDER_BATCH = 200;
/** Messages deleted at the same time: each one waits on file storage. */
const EMPTY_FOLDER_PARALLEL = 8;

/**
 * Permanently deletes everything in the person's own Trash or Spam, through
 * the same path as "Delete forever", so Legal Hold and blob clean-up apply.
 */
export async function emptyFolder(
  db: DatabaseSync,
  blob: BlobStorage,
  userId: string,
  folder: "trash" | "spam"
): Promise<{ deleted: number; remaining: number; legalHold: boolean }> {
  if (isMailboxUnderLegalHold(db, userId)) {
    return { deleted: 0, remaining: 0, legalHold: true };
  }
  const rows = db
    .prepare(
      `SELECT id FROM messages
       WHERE user_id = ? AND folder = ? AND COALESCE(shared_alias_id, '') = ''
       ORDER BY created_at ASC
       LIMIT ${EMPTY_FOLDER_BATCH}`
    )
    .all(userId, folder) as Array<{ id: string }>;

  let deleted = 0;
  const queue = rows.map((row) => row.id);
  const deleteNext = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const res = await permanentlyDeleteMessage(db, blob, id, userId);
      if (res.deleted) deleted += 1;
    }
  };
  await Promise.all(Array.from({ length: EMPTY_FOLDER_PARALLEL }, deleteNext));
  const left = db
    .prepare(
      "SELECT COUNT(*) as c FROM messages WHERE user_id = ? AND folder = ? AND COALESCE(shared_alias_id, '') = ''"
    )
    .get(userId, folder) as { c: number } | undefined;
  if (deleted > 0) notifyMailboxChange(userId, folder);
  return { deleted, remaining: Number(left?.c || 0), legalHold: false };
}
