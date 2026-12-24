import type { DatabaseSync } from "node:sqlite";
import { isMailboxUnderLegalHold, LEGAL_HOLD_MAILBOX_MESSAGE } from "../mail/message-cleanup";
import { purgeUserData } from "./deletion";

export class MailboxOnHoldError extends Error {
  constructor() {
    super(LEGAL_HOLD_MAILBOX_MESSAGE);
  }
}

/** Shared-inbox mail is stored under one member. Hand it to another before that member goes. */
function handOverSharedMail(db: DatabaseSync, userId: string) {
  const inboxes = db
    .prepare("SELECT DISTINCT shared_alias_id AS id FROM messages WHERE user_id = ? AND COALESCE(shared_alias_id, '') <> ''")
    .all(userId) as Array<{ id: string }>;
  for (const inbox of inboxes) {
    const next = db
      .prepare(
        `SELECT m.user_id FROM shared_inbox_members m JOIN users u ON u.id = m.user_id
         WHERE m.alias_id = ? AND m.user_id <> ? AND u.status = 'active' ORDER BY u.created_at LIMIT 1`
      )
      .get(inbox.id, userId) as { user_id: string } | undefined;
    if (!next) continue;
    const size = db
      .prepare(
        `SELECT COALESCE(SUM(a.size), 0) AS bytes FROM attachments a JOIN messages m ON m.id = a.message_id
         WHERE m.user_id = ? AND m.shared_alias_id = ?`
      )
      .get(userId, inbox.id) as { bytes: number };
    db.prepare("UPDATE messages SET user_id = ? WHERE user_id = ? AND shared_alias_id = ?").run(next.user_id, userId, inbox.id);
    db.prepare("UPDATE users SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?").run(Number(size.bytes), next.user_id);
  }
}

/**
 * Deletes a company mailbox for good: its mail, the files in storage and
 * everything saved for that person. Used by every way an organisation removes
 * someone. Throws MailboxOnHoldError while a legal hold covers the mailbox.
 */
export async function removeMailbox(db: DatabaseSync, userId: string): Promise<{ messages: number; blobs: number }> {
  if (isMailboxUnderLegalHold(db, userId)) throw new MailboxOnHoldError();
  handOverSharedMail(db, userId);
  const { messages, blobs } = await purgeUserData(db, userId, {
    // The company keeps its domain, so the address can be used again.
    retire: false,
    // Logs follow their own 90 days, and links already sent work until they expire.
    keepTables: ["security_events", "abuse_cases", "big_files", "protected_messages"],
  });
  return { messages, blobs };
}
