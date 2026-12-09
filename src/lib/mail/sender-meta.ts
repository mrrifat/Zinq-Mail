import type { DatabaseSync } from "node:sqlite";

const ensuredDbs = new WeakSet<object>();

export function ensureSenderMetaTable(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS message_sender_meta (
      message_id TEXT PRIMARY KEY,
      sent_by_user_id TEXT NOT NULL,
      sent_by_email TEXT NOT NULL,
      sent_by_name TEXT NOT NULL,
      on_behalf_of TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  ensuredDbs.add(db);
}

export function recordSenderMeta(
  db: DatabaseSync,
  input: {
    messageId: string;
    sentByUserId: string;
    sentByEmail: string;
    sentByName: string;
    onBehalfOf: string;
  }
): void {
  ensureSenderMetaTable(db);
  db.prepare(
    `INSERT INTO message_sender_meta (
       message_id, sent_by_user_id, sent_by_email, sent_by_name, on_behalf_of
     ) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (message_id) DO UPDATE SET
       sent_by_user_id = EXCLUDED.sent_by_user_id,
       sent_by_email = EXCLUDED.sent_by_email,
       sent_by_name = EXCLUDED.sent_by_name,
       on_behalf_of = EXCLUDED.on_behalf_of`
  ).run(
    input.messageId,
    input.sentByUserId,
    input.sentByEmail.toLowerCase(),
    input.sentByName,
    input.onBehalfOf.toLowerCase()
  );
}

export interface SenderMetaInfo {
  sent_by_email: string;
  sent_by_name: string;
  on_behalf_of: string;
}

export function getSenderMetaForMessages(
  db: DatabaseSync,
  messageIds: string[]
): Map<string, SenderMetaInfo> {
  const result = new Map<string, SenderMetaInfo>();
  if (messageIds.length === 0) return result;
  ensureSenderMetaTable(db);
  const placeholders = messageIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT message_id, sent_by_email, sent_by_name, on_behalf_of
       FROM message_sender_meta
       WHERE message_id IN (${placeholders})`
    )
    .all(...messageIds) as Array<{
    message_id: string;
    sent_by_email: string;
    sent_by_name: string;
    on_behalf_of: string;
  }>;
  for (const r of rows) {
    result.set(r.message_id, {
      sent_by_email: r.sent_by_email,
      sent_by_name: r.sent_by_name,
      on_behalf_of: r.on_behalf_of,
    });
  }
  return result;
}
