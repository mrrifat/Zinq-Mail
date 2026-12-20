import type { DatabaseSync } from "node:sqlite";

/**
 * "Reply later" and "Set aside" piles. A message in a pile leaves the webmail
 * inbox and waits in its pile until the person takes it out (or, for Reply
 * later, answers the conversation). The message keeps its folder, so mail
 * apps (IMAP) still see it in the inbox.
 */
export const PILES = ["reply_later", "set_aside"] as const;
export type Pile = (typeof PILES)[number];

export function isPile(value: unknown): value is Pile {
  return typeof value === "string" && (PILES as readonly string[]).includes(value);
}

let pileTablesReady = false;
export function ensurePileTables(db: DatabaseSync): void {
  if (pileTablesReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS message_piles (
      message_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      pile TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_message_piles_user ON message_piles(user_id, pile);
  `);
  pileTablesReady = true;
}

/** SQL for "message m is in a pile" (any pile when pile is omitted). */
export function pileSql(pile?: Pile): string {
  return pile
    ? `EXISTS (SELECT 1 FROM message_piles mp WHERE mp.message_id = m.id AND mp.pile = '${pile}')`
    : "EXISTS (SELECT 1 FROM message_piles mp WHERE mp.message_id = m.id)";
}

/**
 * Puts the person's own messages into a pile, or takes them out (pile null).
 * Returns how many messages changed.
 */
export function setPile(
  db: DatabaseSync,
  userId: string,
  messageIds: string[],
  pile: Pile | null
): number {
  ensurePileTables(db);
  let changed = 0;
  for (const id of Array.from(new Set(messageIds)).slice(0, 500)) {
    const own = db
      .prepare("SELECT 1 FROM messages WHERE id = ? AND user_id = ? AND COALESCE(shared_alias_id, '') = ''")
      .get(id, userId);
    if (!own) continue;
    db.prepare("DELETE FROM message_piles WHERE message_id = ?").run(id);
    if (pile) {
      db.prepare("INSERT INTO message_piles (message_id, user_id, pile) VALUES (?, ?, ?)").run(id, userId, pile);
    }
    changed++;
  }
  return changed;
}

/** Answering a conversation takes it out of Reply later. */
export function clearReplyLaterForThread(db: DatabaseSync, userId: string, threadId: string): void {
  if (!threadId) return;
  ensurePileTables(db);
  db.prepare(
    `DELETE FROM message_piles
     WHERE pile = 'reply_later' AND user_id = ?
       AND message_id IN (SELECT id FROM messages WHERE user_id = ? AND thread_id = ?)`
  ).run(userId, userId, threadId);
}

/**
 * Counts per pile (mail outside Trash and Spam), plus how many of them sit in
 * the inbox folder, which the inbox count leaves out.
 */
export function pileCounts(
  db: DatabaseSync,
  userId: string
): Record<Pile, { total: number; unread: number; inInbox: number; unreadInInbox: number }> {
  ensurePileTables(db);
  const rows = db
    .prepare(
      `SELECT mp.pile as pile, COUNT(*) as total,
              SUM(CASE WHEN m.is_read = 0 THEN 1 ELSE 0 END) as unread,
              SUM(CASE WHEN m.folder = 'inbox' THEN 1 ELSE 0 END) as in_inbox,
              SUM(CASE WHEN m.folder = 'inbox' AND m.is_read = 0 THEN 1 ELSE 0 END) as unread_in_inbox
       FROM message_piles mp JOIN messages m ON m.id = mp.message_id
       WHERE mp.user_id = ? AND m.folder NOT IN ('trash', 'spam')
       GROUP BY mp.pile`
    )
    .all(userId) as Array<{
    pile: string;
    total: number;
    unread: number | null;
    in_inbox: number | null;
    unread_in_inbox: number | null;
  }>;
  const out = {
    reply_later: { total: 0, unread: 0, inInbox: 0, unreadInInbox: 0 },
    set_aside: { total: 0, unread: 0, inInbox: 0, unreadInInbox: 0 },
  };
  for (const r of rows) {
    if (!isPile(r.pile)) continue;
    out[r.pile] = {
      total: Number(r.total || 0),
      unread: Number(r.unread || 0),
      inInbox: Number(r.in_inbox || 0),
      unreadInInbox: Number(r.unread_in_inbox || 0),
    };
  }
  return out;
}
