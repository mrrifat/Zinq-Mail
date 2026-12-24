import crypto from "node:crypto";
import EventEmitter from "node:events";
import type { DatabaseSync } from "node:sqlite";
import MailComposer from "nodemailer/lib/mail-composer";
import { Client as PgClient } from "pg";
import { getDatabaseDriver, getDatabaseUrl, getDb } from "../db";
import type { BlobStorage } from "../storage/blob";
import { cleanRawMessageTrackers } from "./mime-tracker-clean";
import { rewriteEmailHtmlForPrivacy } from "./tracker-proxy";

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
// One listener per IMAP IDLE session and per open webmail tab.
mailEvents.setMaxListeners(5000);

const INSTANCE_ID = crypto.randomUUID();
const MAILBOX_NOTIFY_CHANNEL = "zinq_mailbox_events";

export function notifyMailboxChange(userId: string, folder: string) {
  mailEvents.emit(`mailbox:${userId}:${folder}`);
  mailEvents.emit(`mailbox:${userId}:*`);

  if (getDatabaseDriver() === "postgres") {
    try {
      const payload = JSON.stringify({ userId, folder, origin: INSTANCE_ID });
      getDb()
        .prepare(`SELECT pg_notify('${MAILBOX_NOTIFY_CHANNEL}', ?)`)
        .get(payload);
    } catch (err) {
      console.error("[Zinq IMAP] pg_notify failed:", err);
    }
  }
}

const globalForImapEvents = globalThis as unknown as {
  __zinqMailboxListenerStop?: () => void;
};

export function startMailboxEventListener(): () => void {
  if (getDatabaseDriver() !== "postgres") {
    return () => {};
  }
  if (globalForImapEvents.__zinqMailboxListenerStop) {
    return globalForImapEvents.__zinqMailboxListenerStop;
  }

  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    return () => {};
  }

  let stopped = false;
  let client: PgClient | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;

  const connect = async () => {
    if (stopped) return;
    try {
      const c = new PgClient({ connectionString });
      client = c;
      c.on("notification", (msg) => {
        if (msg.channel !== MAILBOX_NOTIFY_CHANNEL || !msg.payload) return;
        try {
          const parsed = JSON.parse(msg.payload) as {
            userId?: string;
            folder?: string;
            origin?: string;
          };
          if (!parsed.userId || !parsed.folder) return;
          if (parsed.origin === INSTANCE_ID) return;
          mailEvents.emit(`mailbox:${parsed.userId}:${parsed.folder}`);
          mailEvents.emit(`mailbox:${parsed.userId}:*`);
        } catch {
          // Ignore malformed payloads
        }
      });
      c.on("error", (err) => {
        console.error("[Zinq IMAP] LISTEN client error:", err);
      });
      c.on("end", () => {
        if (!stopped) {
          reconnectTimer = setTimeout(() => void connect(), 2000);
          reconnectTimer.unref();
        }
      });
      await c.connect();
      await c.query(`LISTEN ${MAILBOX_NOTIFY_CHANNEL}`);
    } catch (err) {
      console.error("[Zinq IMAP] Failed to start LISTEN client:", err);
      if (!stopped) {
        reconnectTimer = setTimeout(() => void connect(), 2000);
        reconnectTimer.unref();
      }
    }
  };

  void connect();

  const stop = () => {
    stopped = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (client) {
      void client.end().catch(() => {});
      client = null;
    }
    globalForImapEvents.__zinqMailboxListenerStop = undefined;
  };
  globalForImapEvents.__zinqMailboxListenerStop = stop;
  return stop;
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
       ORDER BY created_at ASC, id ASC`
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

/** Times are stored both as "YYYY-MM-DD HH:MM:SS" (UTC) and as ISO text. */
export function messageDate(msg: Pick<StoredMessageRow, "created_at">): Date {
  const text = msg.created_at || "";
  const date = new Date(text.includes("T") ? text : `${text.replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

// Mail the reader received gets tracker protection in mail apps too. Their own
// sent mail and drafts are served as written.
function wantsTrackerCleaning(msg: StoredMessageRow): boolean {
  return msg.folder !== "sent" && msg.folder !== "drafts";
}

// IMAP apps fetch the same message several times (size, headers, body).
// Cleaning gives the same result each time; small cleaned copies are kept
// for a while so it doesn't have to run again.
const CLEAN_CACHE_LIMIT = 300;
const CLEAN_CACHE_MAX_BYTES = 512 * 1024;
const cleanCache = new Map<string, Buffer>();

function cleanWithCache(key: string, raw: Buffer): Buffer {
  const cached = cleanCache.get(key);
  if (cached) return cached;
  const cleaned = cleanRawMessageTrackers(raw);
  if (cleaned.length > CLEAN_CACHE_MAX_BYTES) return cleaned;
  cleanCache.set(key, cleaned);
  if (cleanCache.size > CLEAN_CACHE_LIMIT) {
    const oldest = cleanCache.keys().next().value;
    if (oldest !== undefined) cleanCache.delete(oldest);
  }
  return cleaned;
}

/**
 * Returns the raw RFC 5322 message buffer from BlobStorage if stored, or
 * synthesizes a valid RFC 5322 message from the database fields & attachments.
 * Received mail has its tracking pixels removed and tracked links cleaned.
 */
export async function getRawMessageBuffer(
  db: DatabaseSync,
  blob: BlobStorage,
  msg: StoredMessageRow,
  /** `original`: exactly as stored, with trackers and Bcc. For someone's own export. */
  options: { original?: boolean } = {}
): Promise<Buffer> {
  const clean = !options.original && wantsTrackerCleaning(msg);
  if (msg.raw_storage_key) {
    const raw = await blob.get(msg.raw_storage_key);
    if (raw && raw.length > 0) {
      return clean ? cleanWithCache(msg.raw_storage_key, raw) : raw;
    }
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
    bcc: options.original ? safeParseArray(msg.bcc_emails) : undefined,
    subject: msg.subject || "(No subject)",
    text: msg.text_body || undefined,
    html:
      (msg.html_body && clean
        ? rewriteEmailHtmlForPrivacy(msg.html_body, { blockTrackers: true, proxyImages: false }).html
        : msg.html_body) || undefined,
    messageId: msg.message_id_header || `<${crypto.randomUUID()}@zinq.local>`,
    inReplyTo: msg.in_reply_to || undefined,
    date: messageDate(msg),
    attachments: mailAttachments,
  });

  const mail = composer.compile();
  mail.keepBcc = Boolean(options.original);
  return mail.build();
}

function safeParseArray(jsonStr: string): string[] {
  try {
    const parsed = JSON.parse(jsonStr || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
