/**
 * Muted conversations: a person stops a thread from coming back to their
 * inbox. New replies are still delivered and searchable, but they are filed
 * in Archive and send no notification. Stored per user in a side table
 * (created lazily); the messages themselves are only moved between folders.
 */
import type { DatabaseSync } from "node:sqlite";

const readyDbs = new WeakSet<object>();

export const MAX_MUTED_THREADS = 200;
export const THREAD_NOT_FOUND = "not_found";

function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS muted_threads (
      user_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      muted_at TEXT NOT NULL,
      PRIMARY KEY (user_id, thread_id)
    )`
  ).run();
  readyDbs.add(db);
}

export function listMutedThreadIds(db: DatabaseSync, userId: string): string[] {
  ensureTable(db);
  const rows = db
    .prepare("SELECT thread_id FROM muted_threads WHERE user_id = ? ORDER BY muted_at DESC")
    .all(userId) as unknown as { thread_id: string }[];
  return rows.map((r) => r.thread_id);
}

export function isThreadMuted(db: DatabaseSync, userId: string, threadId: string): boolean {
  if (!threadId) return false;
  ensureTable(db);
  return Boolean(
    db.prepare("SELECT thread_id FROM muted_threads WHERE user_id = ? AND thread_id = ?").get(userId, threadId)
  );
}

/**
 * Where a newly delivered message goes: a muted conversation skips the
 * inbox. Spam, trash and folders chosen by the person's own rules are kept.
 */
export function folderForDelivery(db: DatabaseSync, userId: string, threadId: string, folder: string): string {
  return folder === "inbox" && isThreadMuted(db, userId, threadId) ? "archive" : folder;
}

/**
 * Mutes or unmutes one of the user's own conversations. Muting also moves
 * what is in the inbox now to Archive. Returns an error message, or null
 * when done. A thread that isn't in this person's mailbox is "not found".
 */
export function setThreadMuted(db: DatabaseSync, userId: string, threadId: string, muted: boolean): string | null {
  ensureTable(db);
  if (!muted) {
    db.prepare("DELETE FROM muted_threads WHERE user_id = ? AND thread_id = ?").run(userId, threadId);
    return null;
  }
  const owns = db.prepare("SELECT id FROM messages WHERE user_id = ? AND thread_id = ? LIMIT 1").get(userId, threadId);
  if (!owns) return THREAD_NOT_FOUND;
  const already = db.prepare("SELECT thread_id FROM muted_threads WHERE user_id = ? AND thread_id = ?").get(userId, threadId);
  if (!already) {
    const count = db.prepare("SELECT COUNT(*) AS n FROM muted_threads WHERE user_id = ?").get(userId) as
      | { n: number | string }
      | undefined;
    if (Number(count?.n ?? 0) >= MAX_MUTED_THREADS) {
      return `You can mute up to ${MAX_MUTED_THREADS} conversations. Unmute one first.`;
    }
    db.prepare("INSERT INTO muted_threads (user_id, thread_id, muted_at) VALUES (?, ?, ?)").run(
      userId,
      threadId,
      new Date().toISOString()
    );
  }
  db.prepare(
    "UPDATE messages SET folder = 'archive' WHERE user_id = ? AND thread_id = ? AND folder = 'inbox' AND (shared_alias_id IS NULL OR shared_alias_id = '')"
  ).run(userId, threadId);
  return null;
}
