import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { simpleParser } from "mailparser";
import { scanRawMessage } from "./clamav";
import { learnRawMessage } from "./spam-learn";
import { allocateImapUid, notifyMailboxChange } from "./imap-store";
import { sanitizeEmailHtml } from "../sanitize-html";
import { getBlobStorage, type DataRegion } from "../storage/blob";

const ensuredDbs = new WeakSet<object>();

export function ensureQuarantineTable(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS quarantined_messages (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      sender_email TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      reason TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'spam',
      status TEXT NOT NULL DEFAULT 'held',
      raw_blob_key TEXT NOT NULL DEFAULT '',
      raw_fallback_b64 TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_quarantine_org ON quarantined_messages(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_quarantine_user ON quarantined_messages(user_id, status);
  `);
  ensuredDbs.add(db);
}

export interface QuarantineHeaderItem {
  id: string;
  sender_email: string;
  recipient_email: string;
  subject: string;
  reason: string;
  kind: string;
  created_at: string;
}

export async function holdMessageInQuarantine(
  db: DatabaseSync,
  input: {
    orgId: string;
    userId: string;
    senderEmail: string;
    recipientEmail: string;
    subject: string;
    reason: string;
    kind: "spam" | "virus";
    rawMessage: Buffer;
  }
): Promise<string> {
  ensureQuarantineTable(db);
  const id = crypto.randomUUID();
  let rawBlobKey = "";
  let rawFallbackB64 = "";

  try {
    const orgRow = db
      .prepare("SELECT data_region FROM organisations WHERE id = ?")
      .get(input.orgId) as { data_region?: string } | undefined;
    const blob = getBlobStorage(orgRow?.data_region as DataRegion | undefined);
    const key = `quarantine/${input.orgId}/${id}.eml`;
    await blob.put(key, input.rawMessage, "message/rfc822");
    rawBlobKey = key;
  } catch {
    rawFallbackB64 = input.rawMessage.toString("base64");
  }

  db.prepare(
    `INSERT INTO quarantined_messages (
       id, org_id, user_id, sender_email, recipient_email,
       subject, reason, kind, status, raw_blob_key, raw_fallback_b64
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'held', ?, ?)`
  ).run(
    id,
    input.orgId,
    input.userId,
    input.senderEmail.toLowerCase(),
    input.recipientEmail.toLowerCase(),
    input.subject || "(No subject)",
    input.reason || "Flagged as spam",
    input.kind,
    rawBlobKey,
    rawFallbackB64
  );

  return id;
}

export function listOrgQuarantine(
  db: DatabaseSync,
  orgId: string
): QuarantineHeaderItem[] {
  ensureQuarantineTable(db);
  // Admins see only headers (sender, recipient, subject, reason, date), never body.
  return db
    .prepare(
      `SELECT id, sender_email, recipient_email, subject, reason, kind, created_at
       FROM quarantined_messages
       WHERE org_id = ? AND status = 'held'
       ORDER BY created_at DESC
       LIMIT 200`
    )
    .all(orgId) as unknown as QuarantineHeaderItem[];
}

export function listUserQuarantine(
  db: DatabaseSync,
  userId: string
): QuarantineHeaderItem[] {
  ensureQuarantineTable(db);
  return db
    .prepare(
      `SELECT id, sender_email, recipient_email, subject, reason, kind, created_at
       FROM quarantined_messages
       WHERE user_id = ? AND status = 'held'
       ORDER BY created_at DESC
       LIMIT 200`
    )
    .all(userId) as unknown as QuarantineHeaderItem[];
}

async function loadRawQuarantineBuffer(
  row: { raw_blob_key: string; raw_fallback_b64: string }
): Promise<Buffer | null> {
  if (row.raw_blob_key) {
    try {
      const buf = await getBlobStorage().get(row.raw_blob_key);
      if (buf) return buf;
    } catch {
      // fall through to fallback
    }
  }
  if (row.raw_fallback_b64) {
    return Buffer.from(row.raw_fallback_b64, "base64");
  }
  return null;
}

export async function releaseQuarantinedMessage(
  db: DatabaseSync,
  scope: { id: string; orgId?: string; userId?: string }
): Promise<{ ok: true; messageId: string } | { ok: false; status: number; error: string }> {
  ensureQuarantineTable(db);
  const row = scope.orgId
    ? (db
        .prepare(
          `SELECT id, org_id, user_id, sender_email, recipient_email, subject, status, raw_blob_key, raw_fallback_b64
           FROM quarantined_messages WHERE id = ? AND org_id = ?`
        )
        .get(scope.id, scope.orgId) as
        | {
            id: string;
            org_id: string;
            user_id: string;
            sender_email: string;
            recipient_email: string;
            subject: string;
            status: string;
            raw_blob_key: string;
            raw_fallback_b64: string;
          }
        | undefined)
    : (db
        .prepare(
          `SELECT id, org_id, user_id, sender_email, recipient_email, subject, status, raw_blob_key, raw_fallback_b64
           FROM quarantined_messages WHERE id = ? AND user_id = ?`
        )
        .get(scope.id, scope.userId || "") as
        | {
            id: string;
            org_id: string;
            user_id: string;
            sender_email: string;
            recipient_email: string;
            subject: string;
            status: string;
            raw_blob_key: string;
            raw_fallback_b64: string;
          }
        | undefined);

  if (!row || row.status !== "held") {
    return { ok: false, status: 404, error: "Quarantined message not found" };
  }

  const rawBuffer = await loadRawQuarantineBuffer(row);
  if (!rawBuffer) {
    return { ok: false, status: 404, error: "Message payload is no longer available" };
  }

  // Released mail is always virus-scanned.
  const scan = await scanRawMessage(rawBuffer, []);
  if (!scan.clean) {
    const msg = scan.signature
      ? `Cannot release: virus detected (${scan.signature})`
      : scan.reason || "Cannot release: virus scanner is currently unavailable";
    return { ok: false, status: 422, error: msg };
  }

  const parsed = await simpleParser(rawBuffer);
  const subject = parsed.subject || row.subject || "(No subject)";
  const textBody = parsed.text || "";
  const htmlBody = typeof parsed.html === "string" ? sanitizeEmailHtml(parsed.html) : "";
  const snippet = (textBody.trim() || htmlBody.replace(/<[^>]+>/g, " ").trim()).slice(0, 140);
  const fromName = parsed.from?.value?.[0]?.name || "";
  const messageIdHeader = parsed.messageId || `<${crypto.randomUUID()}@zinq>`;

  const messageId = crypto.randomUUID();
  const uid = allocateImapUid(db, row.user_id, "inbox");

  db.prepare(
    `INSERT INTO messages (
       id, user_id, thread_id, folder, from_email, from_name, to_emails,
       subject, snippet, text_body, html_body, is_read, imap_uid, message_id_header
     ) VALUES (?, ?, ?, 'inbox', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    messageId,
    row.user_id,
    messageId,
    row.sender_email,
    fromName,
    JSON.stringify([row.recipient_email]),
    subject,
    snippet,
    textBody,
    htmlBody,
    uid,
    messageIdHeader
  );

  db.prepare(
    "UPDATE quarantined_messages SET status = 'released', raw_fallback_b64 = '' WHERE id = ?"
  ).run(row.id);

  if (row.raw_blob_key) {
    try {
      await getBlobStorage().delete(row.raw_blob_key);
    } catch {
      // ignore cleanup error
    }
  }

  // Releasing says "this was good mail": teach the spam filter, without waiting for it.
  void learnRawMessage(rawBuffer, "ham");

  notifyMailboxChange(row.user_id, "inbox");
  return { ok: true, messageId };
}

export async function deleteQuarantinedMessage(
  db: DatabaseSync,
  scope: { id: string; orgId?: string; userId?: string }
): Promise<boolean> {
  ensureQuarantineTable(db);
  const row = scope.orgId
    ? (db
        .prepare(
          "SELECT id, status, raw_blob_key FROM quarantined_messages WHERE id = ? AND org_id = ?"
        )
        .get(scope.id, scope.orgId) as
        | { id: string; status: string; raw_blob_key: string }
        | undefined)
    : (db
        .prepare(
          "SELECT id, status, raw_blob_key FROM quarantined_messages WHERE id = ? AND user_id = ?"
        )
        .get(scope.id, scope.userId || "") as
        | { id: string; status: string; raw_blob_key: string }
        | undefined);

  if (!row || row.status !== "held") return false;

  db.prepare(
    "UPDATE quarantined_messages SET status = 'deleted', raw_fallback_b64 = '' WHERE id = ?"
  ).run(row.id);

  if (row.raw_blob_key) {
    try {
      await getBlobStorage().delete(row.raw_blob_key);
    } catch {
      // ignore cleanup error
    }
  }
  return true;
}
