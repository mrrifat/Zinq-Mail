/**
 * Pinned conversations: a person keeps a few threads at the top of their
 * inbox. Stored per user in a side table (created lazily); pinning never
 * changes the message itself, so mail apps over IMAP are unaffected.
 */
import type { getDb } from "@/lib/db";

type Db = ReturnType<typeof getDb>;
const readyDbs = new WeakSet<object>();

export const MAX_PINNED_THREADS = 25;
export const THREAD_NOT_FOUND = "not_found";

function ensureTable(db: Db) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS pinned_threads (
      user_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      pinned_at TEXT NOT NULL,
      PRIMARY KEY (user_id, thread_id)
    )`
  ).run();
  readyDbs.add(db);
}

export function listPinnedThreadIds(db: Db, userId: string): string[] {
  ensureTable(db);
  const rows = db
    .prepare("SELECT thread_id FROM pinned_threads WHERE user_id = ? ORDER BY pinned_at DESC")
    .all(userId) as unknown as { thread_id: string }[];
  return rows.map((r) => r.thread_id);
}

/**
 * Pins or unpins one of the user's own conversations. Returns an error
 * message, or null when done. A thread that isn't in this person's mailbox
 * is reported as not found.
 */
export function setThreadPinned(db: Db, userId: string, threadId: string, pinned: boolean): string | null {
  ensureTable(db);
  if (!pinned) {
    db.prepare("DELETE FROM pinned_threads WHERE user_id = ? AND thread_id = ?").run(userId, threadId);
    return null;
  }
  const owns = db.prepare("SELECT id FROM messages WHERE user_id = ? AND thread_id = ? LIMIT 1").get(userId, threadId);
  if (!owns) return THREAD_NOT_FOUND;
  const already = db.prepare("SELECT thread_id FROM pinned_threads WHERE user_id = ? AND thread_id = ?").get(userId, threadId);
  if (already) return null;
  const count = db.prepare("SELECT COUNT(*) AS n FROM pinned_threads WHERE user_id = ?").get(userId) as
    | { n: number | string }
    | undefined;
  if (Number(count?.n ?? 0) >= MAX_PINNED_THREADS) {
    return `You can pin up to ${MAX_PINNED_THREADS} conversations. Unpin one first.`;
  }
  db.prepare("INSERT INTO pinned_threads (user_id, thread_id, pinned_at) VALUES (?, ?, ?)").run(
    userId,
    threadId,
    new Date().toISOString()
  );
  return null;
}
