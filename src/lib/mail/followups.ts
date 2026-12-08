import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

let ensured = false;

export function ensureFollowUpNudgesTable(db: DatabaseSync): void {
  if (ensured) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS follow_up_nudges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      recipient_emails TEXT NOT NULL,
      remind_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_followup_user_status ON follow_up_nudges(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_followup_thread ON follow_up_nudges(user_id, thread_id);
  `);
  ensured = true;
}

export interface FollowUpNudge {
  id: string;
  user_id: string;
  message_id: string;
  thread_id: string;
  subject: string;
  recipient_emails: string;
  remind_at: string;
  status: "pending" | "replied" | "due" | "dismissed";
  created_at: string;
}

export function scheduleFollowUpNudge(
  db: DatabaseSync,
  input: {
    userId: string;
    messageId: string;
    threadId: string;
    subject: string;
    recipients: string[];
    days: number;
    nowMs?: number;
  }
): FollowUpNudge {
  ensureFollowUpNudgesTable(db);
  const nowMs = input.nowMs ?? Date.now();
  const days = Math.max(1, Math.min(30, Math.round(input.days)));
  const createdAt = new Date(nowMs).toISOString();
  const remindAt = new Date(nowMs + days * 86_400_000).toISOString();
  const id = crypto.randomUUID();
  const recipientEmails = input.recipients.join(", ");

  db.prepare(
    `INSERT INTO follow_up_nudges (
      id, user_id, message_id, thread_id, subject, recipient_emails, remind_at, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(
    id,
    input.userId,
    input.messageId,
    input.threadId,
    input.subject,
    recipientEmails,
    remindAt,
    createdAt
  );

  return {
    id,
    user_id: input.userId,
    message_id: input.messageId,
    thread_id: input.threadId,
    subject: input.subject,
    recipient_emails: recipientEmails,
    remind_at: remindAt,
    status: "pending",
    created_at: createdAt,
  };
}

/**
 * Marks any pending/due follow-up nudges on this thread as replied so the user
 * isn't nudged after the recipient already responded.
 */
export function clearFollowUpOnReply(
  db: DatabaseSync,
  userId: string,
  threadId: string
): number {
  if (!threadId) return 0;
  ensureFollowUpNudgesTable(db);
  const res = db
    .prepare(
      `UPDATE follow_up_nudges
       SET status = 'replied'
       WHERE user_id = ? AND thread_id = ? AND status IN ('pending', 'due')`
    )
    .run(userId, threadId);
  return Number(res.changes ?? 0);
}

/**
 * Checks pending nudges whose `remind_at` has passed. If a reply arrived in
 * `messages` after `created_at`, marks them 'replied'; otherwise marks 'due'
 * and attaches a reminder on the sent message so it surfaces in webmail.
 */
export function processDueFollowUpNudges(
  db: DatabaseSync,
  nowMs = Date.now()
): { triggered: number; clearedByReply: number } {
  ensureFollowUpNudgesTable(db);
  const nowIso = new Date(nowMs).toISOString();

  const dueRows = db
    .prepare(
      `SELECT f.id, f.user_id, f.message_id, f.thread_id, f.subject, f.recipient_emails, f.created_at
       FROM follow_up_nudges f
       WHERE f.status = 'pending' AND f.remind_at <= ?
       LIMIT 100`
    )
    .all(nowIso) as Array<{
    id: string;
    user_id: string;
    message_id: string;
    thread_id: string;
    subject: string;
    recipient_emails: string;
    created_at: string;
  }>;

  let triggered = 0;
  let clearedByReply = 0;

  for (const row of dueRows) {
    const reply = db
      .prepare(
        `SELECT m.id
         FROM messages m
         JOIN users u ON u.id = m.user_id
         WHERE m.user_id = ?
           AND m.thread_id = ?
           AND m.id != ?
           AND m.created_at > ?
           AND LOWER(m.from_email) != LOWER(u.email)
           AND m.folder NOT IN ('trash', 'spam', 'drafts')
         LIMIT 1`
      )
      .get(row.user_id, row.thread_id, row.message_id, row.created_at) as
      | { id: string }
      | undefined;

    if (reply) {
      db.prepare("UPDATE follow_up_nudges SET status = 'replied' WHERE id = ?").run(
        row.id
      );
      clearedByReply++;
      continue;
    }

    db.prepare("UPDATE follow_up_nudges SET status = 'due' WHERE id = ?").run(row.id);
    db.prepare(
      `UPDATE messages
       SET remind_at = ?, reminder_triggered = 0, reminder_note = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      nowIso,
      `No reply yet from ${row.recipient_emails || "recipient"}`,
      row.message_id,
      row.user_id
    );
    triggered++;
  }

  return { triggered, clearedByReply };
}

export function listUserFollowUpNudges(
  db: DatabaseSync,
  userId: string
): FollowUpNudge[] {
  ensureFollowUpNudgesTable(db);
  return db
    .prepare(
      `SELECT * FROM follow_up_nudges
       WHERE user_id = ? AND status IN ('pending', 'due')
       ORDER BY remind_at ASC`
    )
    .all(userId) as unknown as FollowUpNudge[];
}
