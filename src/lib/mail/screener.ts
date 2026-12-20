import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getUserPreferences } from "../settings/preferences";
import { notifyMailboxChange } from "./imap-store";

/**
 * The Screener: with it switched on, mail from someone writing for the first
 * time waits in "Screener" instead of the inbox until the person says yes
 * (their mail goes to the inbox from now on) or no (blocked, to Spam).
 *
 * Mail stays in the inbox folder in the database, so mail apps (IMAP) still
 * see it; only the webmail inbox holds it back. A row in screener_pending is
 * what marks a message as waiting.
 */
let screenerTablesReady = false;
export function ensureScreenerTables(db: DatabaseSync): void {
  if (screenerTablesReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS screener_pending (
      message_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_screener_pending_user ON screener_pending(user_id, sender);
    CREATE TABLE IF NOT EXISTS screener_decisions (
      user_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      decision TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, sender)
    );
  `);
  screenerTablesReady = true;
}

function normalize(email: string): string {
  return (email || "").trim().toLowerCase();
}

/**
 * True when nothing shows the person already knows this sender: no earlier
 * decision, not in contacts or the safe list, never written to, and no
 * earlier mail from them outside the Screener (mail from before the Screener
 * was switched on counts as known).
 */
export function isFirstTimeSender(
  db: DatabaseSync,
  userId: string,
  senderEmail: string,
  excludeMessageId = ""
): boolean {
  ensureScreenerTables(db);
  const sender = normalize(senderEmail);
  if (!sender || !sender.includes("@")) return false;
  const domain = sender.split("@")[1] || "";

  const decided = db
    .prepare("SELECT 1 FROM screener_decisions WHERE user_id = ? AND sender = ?")
    .get(userId, sender);
  if (decided) return false;

  const listed = db
    .prepare(
      "SELECT 1 FROM sender_lists WHERE user_id = ? AND list_type = 'safe' AND (entry = ? OR entry = ?)"
    )
    .get(userId, sender, domain);
  if (listed) return false;

  const contact = db
    .prepare("SELECT 1 FROM contacts WHERE user_id = ? AND LOWER(email) = ?")
    .get(userId, sender);
  if (contact) return false;

  // to_emails/cc_emails are JSON arrays: match the quoted address.
  const like = `%"${sender.replace(/[%_"]/g, "")}"%`;
  const wroteTo = db
    .prepare(
      `SELECT 1 FROM messages
       WHERE user_id = ? AND folder = 'sent' AND (LOWER(to_emails) LIKE ? OR LOWER(cc_emails) LIKE ?)
       LIMIT 1`
    )
    .get(userId, like, like);
  if (wroteTo) return false;

  const earlier = db
    .prepare(
      `SELECT 1 FROM messages m
       WHERE m.user_id = ? AND LOWER(m.from_email) = ? AND m.id != ?
         AND COALESCE(m.shared_alias_id, '') = ''
         AND m.folder NOT IN ('spam', 'trash')
         AND NOT EXISTS (SELECT 1 FROM screener_pending sp WHERE sp.message_id = m.id)
       LIMIT 1`
    )
    .get(userId, sender, excludeMessageId);
  if (earlier) return false;

  return true;
}

/** Called for each new inbox message; returns true when it was held back. */
export function screenIncomingMessage(
  db: DatabaseSync,
  userId: string,
  messageId: string,
  senderEmail: string
): boolean {
  const prefs = getUserPreferences(db, userId);
  if (!prefs.screenerEnabled) return false;
  ensureScreenerTables(db);
  if (!isFirstTimeSender(db, userId, senderEmail, messageId)) return false;
  db.prepare(
    "INSERT OR IGNORE INTO screener_pending (message_id, user_id, sender) VALUES (?, ?, ?)"
  ).run(messageId, userId, normalize(senderEmail));
  return true;
}

/** SQL for "this message is waiting in the Screener" (alias m). */
export const SCREENER_PENDING_SQL =
  "EXISTS (SELECT 1 FROM screener_pending sp WHERE sp.message_id = m.id)";

/**
 * The person's answer for a sender. "allow": their waiting mail goes to the
 * inbox and later mail skips the Screener. "block": the sender joins the
 * blocked list and their waiting mail moves to Spam.
 */
export function decideScreenerSender(
  db: DatabaseSync,
  userId: string,
  senderEmail: string,
  decision: "allow" | "block"
): { moved: number } {
  ensureScreenerTables(db);
  const sender = normalize(senderEmail);
  db.prepare("DELETE FROM screener_decisions WHERE user_id = ? AND sender = ?").run(userId, sender);
  db.prepare(
    "INSERT INTO screener_decisions (user_id, sender, decision) VALUES (?, ?, ?)"
  ).run(userId, sender, decision);

  const pending = db
    .prepare("SELECT message_id FROM screener_pending WHERE user_id = ? AND sender = ?")
    .all(userId, sender) as Array<{ message_id: string }>;
  db.prepare("DELETE FROM screener_pending WHERE user_id = ? AND sender = ?").run(userId, sender);

  if (decision === "block") {
    db.prepare(
      "DELETE FROM sender_lists WHERE user_id = ? AND entry = ? AND list_type = 'safe'"
    ).run(userId, sender);
    db.prepare(
      "INSERT OR IGNORE INTO sender_lists (id, user_id, list_type, entry) VALUES (?, ?, 'blocked', ?)"
    ).run(crypto.randomUUID(), userId, sender);
    for (const row of pending) {
      db.prepare(
        "UPDATE messages SET folder = 'spam' WHERE id = ? AND user_id = ? AND folder = 'inbox'"
      ).run(row.message_id, userId);
    }
    if (pending.length) {
      notifyMailboxChange(userId, "inbox");
      notifyMailboxChange(userId, "spam");
    }
  } else if (pending.length) {
    notifyMailboxChange(userId, "inbox");
  }
  return { moved: pending.length };
}

/** How many messages and senders are waiting. */
export function screenerCounts(
  db: DatabaseSync,
  userId: string
): { total: number; unread: number } {
  ensureScreenerTables(db);
  const row = db
    .prepare(
      `SELECT COUNT(*) as total, SUM(CASE WHEN m.is_read = 0 THEN 1 ELSE 0 END) as unread
       FROM screener_pending sp JOIN messages m ON m.id = sp.message_id
       WHERE sp.user_id = ? AND m.folder = 'inbox'`
    )
    .get(userId) as { total: number; unread: number | null } | undefined;
  return { total: Number(row?.total || 0), unread: Number(row?.unread || 0) };
}
