import type { DatabaseSync } from "node:sqlite";
import { ensureUnsubscribeTables, senderKeyFor } from "./unsubscribe";
import { notifyMailboxChange } from "./imap-store";

/**
 * "Subscriptions": every sender of list mail (mail with a List-Unsubscribe
 * header), with how much they send, so the person can unsubscribe, block or
 * clear them out in one place.
 */
export interface Subscription {
  sender: string;
  name: string;
  total: number;
  unread: number;
  inInbox: number;
  lastAt: string;
  latestMessageId: string;
  perMonth: number;
  unsubscribed: boolean;
  blocked: boolean;
}

interface Row {
  id: string;
  from_email: string;
  from_name: string;
  created_at: string;
  is_read: number;
  folder: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Groups list mail rows by sender (pure, for tests). */
export function groupSubscriptions(
  rows: Row[],
  unsubscribed: Set<string>,
  blocked: Set<string>,
  now: Date = new Date()
): Subscription[] {
  const bySender = new Map<string, Subscription & { firstAt: string }>();
  for (const r of rows) {
    const sender = senderKeyFor(r.from_email);
    if (!sender) continue;
    let s = bySender.get(sender);
    if (!s) {
      s = {
        sender,
        name: r.from_name || "",
        total: 0,
        unread: 0,
        inInbox: 0,
        lastAt: r.created_at,
        firstAt: r.created_at,
        latestMessageId: r.id,
        perMonth: 0,
        unsubscribed: unsubscribed.has(sender),
        blocked: blocked.has(sender) || blocked.has(sender.split("@")[1] || ""),
      };
      bySender.set(sender, s);
    }
    s.total++;
    if (Number(r.is_read) === 0) s.unread++;
    if (r.folder === "inbox") s.inInbox++;
    if (r.created_at > s.lastAt) {
      s.lastAt = r.created_at;
      s.latestMessageId = r.id;
      if (r.from_name) s.name = r.from_name;
    }
    if (r.created_at < s.firstAt) s.firstAt = r.created_at;
  }
  const out: Subscription[] = [];
  for (const { firstAt, ...s } of bySender.values()) {
    const first = new Date(firstAt).getTime();
    const spanDays = Number.isFinite(first) ? Math.max(30, (now.getTime() - first) / DAY_MS) : 30;
    out.push({ ...s, perMonth: Math.round((s.total / spanDays) * 30 * 10) / 10 });
  }
  return out.sort((a, b) => b.total - a.total || (a.lastAt < b.lastAt ? 1 : -1));
}

export function listSubscriptions(db: DatabaseSync, userId: string): Subscription[] {
  ensureUnsubscribeTables(db);
  const rows = db
    .prepare(
      `SELECT m.id, m.from_email, m.from_name, m.created_at, m.is_read, m.folder
       FROM messages m JOIN message_unsubscribe_meta um ON um.message_id = m.id
       WHERE m.user_id = ? AND COALESCE(m.shared_alias_id, '') = ''
         AND m.folder NOT IN ('sent', 'drafts', 'trash')
       ORDER BY m.created_at DESC
       LIMIT 20000`
    )
    .all(userId) as unknown as Row[];
  const unsubscribed = new Set(
    (
      db.prepare("SELECT sender_key FROM unsubscribed_senders WHERE user_id = ?").all(userId) as Array<{
        sender_key: string;
      }>
    ).map((r) => r.sender_key)
  );
  const blocked = new Set(
    (
      db
        .prepare("SELECT entry FROM sender_lists WHERE user_id = ? AND list_type = 'blocked'")
        .all(userId) as Array<{ entry: string }>
    ).map((r) => String(r.entry).toLowerCase())
  );
  return groupSubscriptions(rows, unsubscribed, blocked);
}

/** Moves every inbox message from one sender to Archive. */
export function archiveAllFromSender(db: DatabaseSync, userId: string, sender: string): number {
  const key = senderKeyFor(sender);
  if (!key) return 0;
  const result = db
    .prepare(
      `UPDATE messages SET folder = 'archive'
       WHERE user_id = ? AND COALESCE(shared_alias_id, '') = '' AND folder = 'inbox' AND LOWER(from_email) = ?`
    )
    .run(userId, key);
  const changed = Number(result.changes || 0);
  if (changed > 0) notifyMailboxChange(userId, "inbox");
  return changed;
}
