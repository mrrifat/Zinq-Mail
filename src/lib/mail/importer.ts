import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { simpleParser, type AddressObject } from "mailparser";
import type { BlobStorage } from "../storage/blob";
import { allocateImapUid, notifyMailboxChange } from "./imap-store";
import { addStorageUsage } from "./routing";
import { scanRawMessage } from "./clamav";

function extractAddresses(
  field: AddressObject | AddressObject[] | undefined
): string[] {
  if (!field) return [];
  const list = Array.isArray(field) ? field : [field];
  return list
    .flatMap((obj) => obj.value || [])
    .map((v) => v.address?.toLowerCase() || "")
    .filter(Boolean);
}

export function mapRemoteFolderToZinq(remoteFolder: string): string {
  const clean = remoteFolder.trim().replace(/^"+|"+$/g, "").toLowerCase();
  if (clean === "inbox") return "inbox";
  if (
    clean.includes("sent") ||
    clean === "[gmail]/sent mail" ||
    clean === "sent items" ||
    clean === "sent messages"
  ) {
    return "sent";
  }
  if (clean.includes("draft")) return "drafts";
  if (clean.includes("junk") || clean.includes("spam")) return "spam";
  if (
    clean.includes("trash") ||
    clean.includes("deleted") ||
    clean === "[gmail]/bin"
  ) {
    return "trash";
  }
  if (clean.includes("archive") || clean === "[gmail]/all mail") {
    return "archive";
  }
  return "archive";
}

/**
 * Splits an .mbox file (mboxo/mboxrd) into individual RFC 5322 message buffers.
 */
export function parseMboxMessages(mboxBuffer: Buffer): Buffer[] {
  // latin1 keeps every byte as it is: emails in one file can use different encodings.
  const text = mboxBuffer.toString("latin1");
  const lines = text.split(/\r?\n/);
  const messages: string[][] = [];
  let current: string[] | null = null;

  for (const line of lines) {
    if (line.startsWith("From ") && (current === null || current.length > 0)) {
      if (current && current.length > 0) {
        messages.push(current);
      }
      current = [];
      continue;
    }
    if (current !== null) {
      // Unescape mboxo/mboxrd ">From " lines
      current.push(/^>+From /.test(line) ? line.slice(1) : line);
    } else if (line.trim()) {
      // Fallback if file doesn't start with a "From " separator
      current = [line];
    }
  }

  if (current && current.length > 0) {
    messages.push(current);
  }

  return messages
    .map((m) => m.join("\r\n").replace(/^[\r\n]+|[ \t\r\n]+$/g, ""))
    .filter(Boolean)
    .map((raw) => Buffer.from(raw, "latin1"));
}

export interface ImportMessageOptions {
  userId: string;
  folder: string;
  rawBuffer: Buffer;
  isRead?: boolean;
  isStarred?: boolean;
  isAnswered?: boolean;
}

export async function importRawEmlMessage(
  db: DatabaseSync,
  blob: BlobStorage,
  opts: ImportMessageOptions
): Promise<"imported" | "skipped"> {
  const parsed = await simpleParser(opts.rawBuffer);
  const messageIdHeader = parsed.messageId?.trim() || "";

  if (messageIdHeader) {
    const existing = db
      .prepare(
        `SELECT id FROM messages
         WHERE user_id = ? AND folder = ? AND message_id_header = ?
         LIMIT 1`
      )
      .get(opts.userId, opts.folder, messageIdHeader);
    if (existing) {
      return "skipped";
    }
  }

  // Virus scan: infected mail is left out of the import; a scanner outage stops it (retry later).
  const scan = await scanRawMessage(
    opts.rawBuffer,
    (parsed.attachments || []).map((att) => ({ filename: att.filename || "attachment", content: att.content }))
  );
  if (!scan.clean) {
    if (scan.scannerError) throw new Error(scan.reason || "Virus scanner unavailable");
    console.warn(`[Zinq Import] Skipped infected message for ${opts.userId}: ${scan.signature || scan.reason}`);
    return "skipped";
  }

  const fromEntry = parsed.from?.value?.[0];
  // An unsent draft often has no sender yet: it belongs to the mailbox owner.
  const owner =
    !fromEntry?.address && opts.folder === "drafts"
      ? (db.prepare("SELECT email, name FROM users WHERE id = ?").get(opts.userId) as
          | { email: string; name: string | null }
          | undefined)
      : undefined;
  const fromEmail = fromEntry?.address?.toLowerCase() || owner?.email || "imported@unknown";
  const fromName = fromEntry?.name || owner?.name || "";
  const toEmails = extractAddresses(parsed.to);
  const ccEmails = extractAddresses(parsed.cc);
  const subject = parsed.subject || "(No subject)";
  const textBody = parsed.text || "";
  const htmlBody = typeof parsed.html === "string" ? parsed.html : "";
  const snippet = (
    textBody.trim() ||
    htmlBody
      .replace(/<(style|script|title)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ").trim()
  ).slice(0, 140);

  const createdAt =
    parsed.date && !Number.isNaN(parsed.date.getTime())
      ? parsed.date.toISOString().replace("T", " ").slice(0, 19)
      : new Date().toISOString().replace("T", " ").slice(0, 19);

  let threadId: string = crypto.randomUUID();
  const inReplyTo = parsed.inReplyTo || "";
  if (inReplyTo) {
    const parent = db
      .prepare(
        "SELECT thread_id FROM messages WHERE user_id = ? AND message_id_header = ? LIMIT 1"
      )
      .get(opts.userId, inReplyTo) as { thread_id: string } | undefined;
    if (parent) threadId = parent.thread_id;
  }

  const msgId = crypto.randomUUID();
  const rawKey = `raw/${msgId}.eml`;
  await blob.put(rawKey, opts.rawBuffer, "message/rfc822");
  const uid = allocateImapUid(db, opts.userId, opts.folder);

  db.prepare(
    `INSERT INTO messages (
      id, user_id, thread_id, folder, from_email, from_name,
      to_emails, cc_emails, bcc_emails, subject, snippet,
      text_body, html_body, is_read, is_starred, is_answered,
      imap_uid, message_id_header, in_reply_to, raw_storage_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    msgId,
    opts.userId,
    threadId,
    opts.folder,
    fromEmail,
    fromName,
    JSON.stringify(toEmails),
    JSON.stringify(ccEmails),
    subject,
    snippet,
    textBody,
    htmlBody,
    opts.isRead ? 1 : 0,
    opts.isStarred ? 1 : 0,
    opts.isAnswered ? 1 : 0,
    uid,
    messageIdHeader || `<${crypto.randomUUID()}@zinq.local>`,
    inReplyTo,
    rawKey,
    createdAt
  );

  if (parsed.attachments?.length) {
    const attStmt = db.prepare(
      `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key)
       VALUES (?, ?, ?, ?, ?, '', ?)`
    );
    for (const att of parsed.attachments) {
      const attId = crypto.randomUUID();
      const attKey = `attachments/${msgId}/${attId}`;
      await blob.put(
        attKey,
        att.content,
        att.contentType || "application/octet-stream"
      );
      attStmt.run(
        attId,
        msgId,
        att.filename || "attachment",
        att.contentType || "application/octet-stream",
        att.size || att.content.length,
        attKey
      );
    }
  }

  addStorageUsage(db, opts.userId, opts.rawBuffer.length);
  notifyMailboxChange(opts.userId, opts.folder);
  return "imported";
}

export async function importMboxBuffer(
  db: DatabaseSync,
  blob: BlobStorage,
  userId: string,
  folder: string,
  mboxBuffer: Buffer
): Promise<{ total: number; imported: number; skipped: number; failed: number }> {
  const chunks = parseMboxMessages(mboxBuffer);
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const rawBuffer of chunks) {
    try {
      const outcome = await importRawEmlMessage(db, blob, {
        userId,
        folder,
        rawBuffer,
        isRead: true,
      });
      if (outcome === "imported") imported++;
      else skipped++;
    } catch {
      failed++;
    }
  }

  return { total: chunks.length, imported, skipped, failed };
}
