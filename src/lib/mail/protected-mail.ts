import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { BlobStorage } from "../storage/blob";

/**
 * Password-protected email to people outside Zinq. The message (text, HTML
 * and files) is stored encrypted with a key made from the password the sender
 * chose; Zinq keeps no copy of the password. Outside recipients get a short
 * email with a link, and the email opens on that page with the password.
 */

export const PROTECTED_DAYS = [1, 7, 30] as const;
export const PROTECTED_MAX_TRIES = 10;

export interface ProtectedContent {
  subject: string;
  fromEmail: string;
  fromName: string;
  text: string;
  html: string;
  attachments: Array<{ filename: string; contentType: string; contentBase64: string }>;
}

interface ProtectedRow {
  id: string;
  token: string;
  user_id: string;
  from_email: string;
  from_name: string;
  hint: string;
  salt: string;
  expires_at: string;
  failed_tries: number;
  locked_until: string;
}

const readyDbs = new WeakSet<DatabaseSync>();

export function ensureProtectedTables(db: DatabaseSync): void {
  if (readyDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS protected_messages (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      from_email TEXT NOT NULL,
      from_name TEXT NOT NULL DEFAULT '',
      hint TEXT NOT NULL DEFAULT '',
      salt TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      failed_tries INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_protected_messages_expires ON protected_messages(expires_at);
  `);
  readyDbs.add(db);
}

function keyFor(password: string, salt: Buffer): Buffer {
  return crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function protectedBlobKey(row: Pick<ProtectedRow, "user_id" | "id">): string {
  return `protected/${row.user_id}/${row.id}`;
}

/** Stores the message encrypted with the password; returns the link token. */
export async function createProtectedMessage(
  db: DatabaseSync,
  blob: BlobStorage,
  input: { userId: string; password: string; hint?: string; days: number; content: ProtectedContent }
): Promise<{ id: string; token: string; expiresAt: string }> {
  ensureProtectedTables(db);
  if (input.password.length < 8) throw new Error("The password needs at least 8 characters.");
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(18).toString("base64url");
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor(input.password, salt), iv);
  const plain = Buffer.from(JSON.stringify(input.content), "utf8");
  const sealed = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const days = PROTECTED_DAYS.includes(input.days as (typeof PROTECTED_DAYS)[number]) ? input.days : 7;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  await blob.put(protectedBlobKey({ user_id: input.userId, id }), sealed, "application/octet-stream");
  db.prepare(
    `INSERT INTO protected_messages (id, token, user_id, from_email, from_name, hint, salt, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    token,
    input.userId,
    input.content.fromEmail,
    input.content.fromName,
    (input.hint || "").slice(0, 120),
    salt.toString("base64"),
    expiresAt
  );
  return { id, token, expiresAt };
}

/** What the public page may show before the password: sender, hint, expiry. */
export function getProtectedInfo(
  db: DatabaseSync,
  token: string
): { fromEmail: string; fromName: string; hint: string; expiresAt: string } | null {
  ensureProtectedTables(db);
  const row = db.prepare("SELECT * FROM protected_messages WHERE token = ?").get(token) as ProtectedRow | undefined;
  if (!row || row.expires_at < new Date().toISOString()) return null;
  return { fromEmail: row.from_email, fromName: row.from_name, hint: row.hint, expiresAt: row.expires_at };
}

export type OpenResult =
  | { ok: true; content: ProtectedContent }
  | { ok: false; reason: "not_found" | "locked" | "wrong_password"; triesLeft?: number };

/** Opens the message with the password. Ten wrong tries lock it for an hour. */
export async function openProtectedMessage(
  db: DatabaseSync,
  blob: BlobStorage,
  token: string,
  password: string,
  now: Date = new Date()
): Promise<OpenResult> {
  ensureProtectedTables(db);
  const row = db.prepare("SELECT * FROM protected_messages WHERE token = ?").get(token) as ProtectedRow | undefined;
  if (!row || row.expires_at < now.toISOString()) return { ok: false, reason: "not_found" };
  if (row.locked_until && row.locked_until > now.toISOString()) return { ok: false, reason: "locked" };
  const sealed = await blob.get(protectedBlobKey(row)).catch(() => null);
  if (!sealed || sealed.length < 29) return { ok: false, reason: "not_found" };
  try {
    const iv = sealed.subarray(0, 12);
    const tag = sealed.subarray(sealed.length - 16);
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(password, Buffer.from(row.salt, "base64")), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(sealed.subarray(12, sealed.length - 16)), decipher.final()]);
    if (row.failed_tries) {
      db.prepare("UPDATE protected_messages SET failed_tries = 0, locked_until = '' WHERE id = ?").run(row.id);
    }
    return { ok: true, content: JSON.parse(plain.toString("utf8")) as ProtectedContent };
  } catch {
    const tries = Number(row.failed_tries || 0) + 1;
    const lock = tries >= PROTECTED_MAX_TRIES ? new Date(now.getTime() + 60 * 60 * 1000).toISOString() : "";
    db.prepare("UPDATE protected_messages SET failed_tries = ?, locked_until = ? WHERE id = ?").run(
      lock ? 0 : tries,
      lock,
      row.id
    );
    if (lock) return { ok: false, reason: "locked" };
    return { ok: false, reason: "wrong_password", triesLeft: PROTECTED_MAX_TRIES - tries };
  }
}

/** Removes one protected message (send undone) by its token, for its owner. */
export async function deleteProtectedByToken(
  db: DatabaseSync,
  blob: BlobStorage,
  userId: string,
  token: string
): Promise<void> {
  ensureProtectedTables(db);
  const row = db
    .prepare("SELECT * FROM protected_messages WHERE token = ? AND user_id = ?")
    .get(token, userId) as ProtectedRow | undefined;
  if (!row) return;
  await blob.delete(protectedBlobKey(row)).catch(() => undefined);
  db.prepare("DELETE FROM protected_messages WHERE id = ?").run(row.id);
}

/** Removes expired protected messages. */
export async function cleanupProtectedMessages(db: DatabaseSync, blob: BlobStorage, now: Date = new Date()): Promise<number> {
  ensureProtectedTables(db);
  const rows = db
    .prepare("SELECT * FROM protected_messages WHERE expires_at < ? LIMIT 200")
    .all(now.toISOString()) as unknown as ProtectedRow[];
  for (const row of rows) {
    await blob.delete(protectedBlobKey(row)).catch(() => undefined);
    db.prepare("DELETE FROM protected_messages WHERE id = ?").run(row.id);
  }
  return rows.length;
}

/** The short email outside recipients get instead of the message itself. */
export function protectedNotice(input: {
  link: string;
  fromName: string;
  fromEmail: string;
  hint?: string;
  expiresAt: string;
}): { text: string; html: string } {
  const who = input.fromName ? `${input.fromName} (${input.fromEmail})` : input.fromEmail;
  const until = new Date(input.expiresAt).toUTCString().replace(/:\d\d GMT$/, " UTC");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const text = [
    `${who} sent you a password-protected email.`,
    "",
    `Open it here: ${input.link}`,
    input.hint ? `Password hint: ${input.hint}` : "",
    "",
    `Ask the sender for the password. The link works until ${until}.`,
  ]
    .filter((l, i, a) => l || (a[i - 1] ?? "x") !== "")
    .join("\n");
  const html =
    `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">` +
    `<p>${esc(who)} sent you a password-protected email.</p>` +
    `<p><a href="${esc(input.link)}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#C94A1E;color:#fff;text-decoration:none;font-weight:600">Open the email</a></p>` +
    (input.hint ? `<p style="color:#4b5563">Password hint: ${esc(input.hint)}</p>` : "") +
    `<p style="color:#6b7280;font-size:13px">Ask the sender for the password. The link works until ${esc(until)}.</p></div>`;
  return { text, html };
}
