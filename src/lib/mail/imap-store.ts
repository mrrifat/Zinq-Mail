import crypto from "node:crypto";
import EventEmitter from "node:events";
import type { DatabaseSync } from "node:sqlite";
import MailComposer from "nodemailer/lib/mail-composer";
import type { BlobStorage } from "../storage/blob";

export interface ImapFolderDef {
  dbFolder: string;
  imapName: string;
  attributes: string[];
}

export const IMAP_FOLDERS: ImapFolderDef[] = [
  { dbFolder: "inbox", imapName: "INBOX", attributes: ["\\HasNoChildren"] },
  { dbFolder: "sent", imapName: "Sent", attributes: ["\\HasNoChildren", "\\Sent"] },
  { dbFolder: "drafts", imapName: "Drafts", attributes: ["\\HasNoChildren", "\\Drafts"] },
  { dbFolder: "archive", imapName: "Archive", attributes: ["\\HasNoChildren", "\\Archive"] },
  { dbFolder: "spam", imapName: "Junk", attributes: ["\\HasNoChildren", "\\Junk"] },
  { dbFolder: "trash", imapName: "Trash", attributes: ["\\HasNoChildren", "\\Trash"] },
];

export const mailEvents = new EventEmitter();
mailEvents.setMaxListeners(200);

export function notifyMailboxChange(userId: string, folder: string) {
  mailEvents.emit(`mailbox:${userId}:${folder}`);
  mailEvents.emit(`mailbox:${userId}:*`);
}

export function normalizeImapFolder(name: string): ImapFolderDef | null {
  const clean = name.trim().replace(/^"+|"+$/g, "");
  const lower = clean.toLowerCase();
  if (lower === "inbox") return IMAP_FOLDERS[0];
  if (lower === "sent" || lower === "sent items" || lower === "sent messages") {
    return IMAP_FOLDERS[1];
  }
  if (lower === "drafts") return IMAP_FOLDERS[2];
  if (lower === "archive" || lower === "all mail") return IMAP_FOLDERS[3];
  if (lower === "junk" || lower === "spam" || lower === "junk e-mail") {
    return IMAP_FOLDERS[4];
  }
  if (lower === "trash" || lower === "deleted" || lower === "deleted items") {
    return IMAP_FOLDERS[5];
  }
  return null;
}

export interface MailboxState {
  uidvalidity: number;
  next_uid: number;
  highest_modseq: number;
}

/**
 * Ensures `imap_mailboxes` exists for `(userId, dbFolder)` and assigns
 * monotonically increasing `imap_uid` values to any messages with `imap_uid = 0`.
 */
export function ensureMailbox(
  db: DatabaseSync,
  userId: string,
  dbFolder: string
): MailboxState {
  let box = db
    .prepare(
      `SELECT uidvalidity, next_uid, highest_modseq
       FROM imap_mailboxes WHERE user_id = ? AND folder = ?`
    )
    .get(userId, dbFolder) as MailboxState | undefined;

  if (!box) {
    const uidvalidity = Math.floor(Date.now() / 1000);
    db.prepare(
      `INSERT OR IGNORE INTO imap_mailboxes (user_id, folder, uidvalidity, next_uid, highest_modseq)
       VALUES (?, ?, ?, 1, 1)`
    ).run(userId, dbFolder, uidvalidity);
    box = db
      .prepare(
        `SELECT uidvalidity, next_uid, highest_modseq
         FROM imap_mailboxes WHERE user_id = ? AND folder = ?`
      )
      .get(userId, dbFolder) as MailboxState;
  }

  const unassigned = db
    .prepare(
      `SELECT id FROM messages
       WHERE user_id = ? AND folder = ? AND shared_alias_id = '' AND imap_uid = 0
       ORDER BY created_at ASC, rowid ASC`
    )
    .all(userId, dbFolder) as Array<{ id: string }>;

  if (unassigned.length > 0) {
    let nextUid = box.next_uid;
    const upd = db.prepare("UPDATE messages SET imap_uid = ? WHERE id = ?");
    for (const row of unassigned) {
      upd.run(nextUid++, row.id);
    }
    const modseq = box.highest_modseq + 1;
    db.prepare(
      `UPDATE imap_mailboxes SET next_uid = ?, highest_modseq = ?
       WHERE user_id = ? AND folder = ?`
    ).run(nextUid, modseq, userId, dbFolder);
    box = { uidvalidity: box.uidvalidity, next_uid: nextUid, highest_modseq: modseq };
  }

  return box;
}

export function allocateImapUid(
  db: DatabaseSync,
  userId: string,
  dbFolder: string
): number {
  const box = ensureMailbox(db, userId, dbFolder);
  const uid = box.next_uid;
  db.prepare(
    `UPDATE imap_mailboxes SET next_uid = ?, highest_modseq = ?
     WHERE user_id = ? AND folder = ?`
  ).run(uid + 1, box.highest_modseq + 1, userId, dbFolder);
  return uid;
}

export function bumpMailboxModseq(
  db: DatabaseSync,
  userId: string,
  dbFolder: string
) {
  const box = ensureMailbox(db, userId, dbFolder);
  db.prepare(
    `UPDATE imap_mailboxes SET highest_modseq = ?
     WHERE user_id = ? AND folder = ?`
  ).run(box.highest_modseq + 1, userId, dbFolder);
  notifyMailboxChange(userId, dbFolder);
}

export interface StoredMessageRow {
  id: string;
  user_id: string;
  thread_id: string;
  folder: string;
  from_email: string;
  from_name: string;
  to_emails: string;
  cc_emails: string;
  bcc_emails: string;
  subject: string;
  snippet: string;
  text_body: string;
  html_body: string;
  is_read: number;
  is_starred: number;
  is_deleted: number;
  is_answered: number;
  imap_uid: number;
  message_id_header: string;
  in_reply_to: string;
  raw_storage_key: string;
  created_at: string;
}

/**
 * Returns the raw RFC 5322 message buffer from BlobStorage if stored, or
 * synthesizes a valid RFC 5322 message from the database fields & attachments.
 */
export async function getRawMessageBuffer(
  db: DatabaseSync,
  blob: BlobStorage,
  msg: StoredMessageRow
): Promise<Buffer> {
  if (msg.raw_storage_key) {
    const raw = await blob.get(msg.raw_storage_key);
    if (raw && raw.length > 0) return raw;
  }

  const toList = safeParseArray(msg.to_emails);
  const ccList = safeParseArray(msg.cc_emails);
  const attachments = db
    .prepare(
      `SELECT id, filename, content_type, content_base64, storage_key
       FROM attachments WHERE message_id = ?`
    )
    .all(msg.id) as Array<{
    id: string;
    filename: string;
    content_type: string;
    content_base64: string;
    storage_key: string;
  }>;

  const mailAttachments: Array<{
    filename: string;
    content: Buffer;
    contentType: string;
  }> = [];

  for (const att of attachments) {
    let content: Buffer | null = null;
    if (att.storage_key) {
      content = await blob.get(att.storage_key);
    }
    if (!content && att.content_base64) {
      content = Buffer.from(att.content_base64, "base64");
    }
    if (content) {
      mailAttachments.push({
        filename: att.filename,
        content,
        contentType: att.content_type || "application/octet-stream",
      });
    }
  }

  const composer = new MailComposer({
    from: msg.from_name
      ? `"${msg.from_name.replace(/"/g, '\\"')}" <${msg.from_email}>`
      : msg.from_email,
    to: toList.length ? toList : undefined,
    cc: ccList.length ? ccList : undefined,
    subject: msg.subject || "(No subject)",
    text: msg.text_body || undefined,
    html: msg.html_body || undefined,
    messageId: msg.message_id_header || `<${crypto.randomUUID()}@zinq.local>`,
    inReplyTo: msg.in_reply_to || undefined,
    date: msg.created_at ? new Date(msg.created_at + "Z") : new Date(),
    attachments: mailAttachments,
  });

  return composer.compile().build();
}

function safeParseArray(jsonStr: string): string[] {
  try {
    const parsed = JSON.parse(jsonStr || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
