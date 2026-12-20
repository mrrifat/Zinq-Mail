import crypto from "node:crypto";
import * as openpgp from "openpgp";
import type { DatabaseSync } from "node:sqlite";
import { getBlobStorage, normalizeDataRegion } from "../storage/blob";

/**
 * Zero-knowledge mode (opt-in, per mailbox).
 *
 * The browser makes an OpenPGP key pair and uploads only the public key plus
 * two locked copies of the private key: one locked with the login password,
 * one with a recovery phrase the server never sees. Mail arrives readable, so
 * spam checks, virus scans, tabs, the Screener, tracker removal and filters
 * still run at delivery. Right after that the body, snippet, raw .eml and
 * attachments are encrypted to the public key and the readable copies are
 * removed. Only the browser can open them again.
 *
 * Sender, recipients, subject and dates stay readable (the inbox list,
 * threading and notifications need them). Shared-inbox mail is never sealed:
 * the whole team must be able to read it.
 *
 * Unlocking in the browser: the browser keeps the opened private key in
 * localStorage, encrypted with a random key that only the server holds, tied
 * to the sign-in session (zk_session_keys). Neither half opens mail on its
 * own, and signing out makes the browser copy useless.
 */

const readyDbs = new WeakSet<object>();
export function ensureZkTables(db: DatabaseSync): void {
  if (readyDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS zk_keys (
      user_id TEXT PRIMARY KEY,
      public_key TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      private_key_password TEXT NOT NULL,
      private_key_phrase TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS zk_messages (
      message_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      raw_sealed INTEGER NOT NULL DEFAULT 0,
      sealed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_zk_messages_user ON zk_messages(user_id);
    CREATE TABLE IF NOT EXISTS zk_attachments (
      attachment_id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS zk_session_keys (
      session_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      secret TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  readyDbs.add(db);
}

export interface ZkKeys {
  publicKey: string;
  fingerprint: string;
  privateKeyPassword: string;
  privateKeyPhrase: string;
}

export function getZkKeys(db: DatabaseSync, userId: string): ZkKeys | null {
  ensureZkTables(db);
  const row = db
    .prepare(
      "SELECT public_key, fingerprint, private_key_password, private_key_phrase FROM zk_keys WHERE user_id = ?"
    )
    .get(userId) as
    | { public_key: string; fingerprint: string; private_key_password: string; private_key_phrase: string }
    | undefined;
  if (!row) return null;
  return {
    publicKey: row.public_key,
    fingerprint: row.fingerprint,
    privateKeyPassword: row.private_key_password,
    privateKeyPhrase: row.private_key_phrase,
  };
}

export function isZkEnabled(db: DatabaseSync, userId: string): boolean {
  ensureZkTables(db);
  return Boolean(db.prepare("SELECT 1 AS ok FROM zk_keys WHERE user_id = ?").get(userId));
}

/** Plain words for refusals of features that would need to read stored mail. */
export const ZK_FEATURE_OFF =
  "This mailbox uses zero-knowledge encryption, so Zinq can't read its email text for this feature.";

/**
 * Checks what the browser uploaded: a public key and two private-key copies of
 * that same key, both still locked. Returns the fingerprint.
 */
export async function validateZkUpload(input: {
  publicKey: string;
  privateKeyPassword: string;
  privateKeyPhrase: string;
}): Promise<string> {
  const pub = await openpgp.readKey({ armoredKey: input.publicKey });
  if (pub.isPrivate()) throw new Error("Expected a public key");
  const fp = pub.getFingerprint();
  for (const armored of [input.privateKeyPassword, input.privateKeyPhrase]) {
    const priv = await openpgp.readPrivateKey({ armoredKey: armored });
    if (priv.getFingerprint() !== fp) throw new Error("Private key does not match the public key");
    if (priv.isDecrypted()) throw new Error("Private key must be locked");
  }
  // The key must be able to encrypt.
  await pub.getEncryptionKey();
  return fp;
}

export function saveZkKeys(db: DatabaseSync, userId: string, keys: ZkKeys): void {
  ensureZkTables(db);
  db.prepare(
    `INSERT INTO zk_keys (user_id, public_key, fingerprint, private_key_password, private_key_phrase)
     VALUES (?, ?, ?, ?, ?)`
  ).run(userId, keys.publicKey, keys.fingerprint, keys.privateKeyPassword, keys.privateKeyPhrase);
}

export function replaceZkPasswordCopy(db: DatabaseSync, userId: string, armored: string): void {
  ensureZkTables(db);
  db.prepare(
    "UPDATE zk_keys SET private_key_password = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(armored, userId);
}

// ---------- Session half of the browser unlock ----------

export function getZkSessionSecret(db: DatabaseSync, userId: string, sessionId: string): string | null {
  ensureZkTables(db);
  const row = db
    .prepare("SELECT secret FROM zk_session_keys WHERE session_id = ? AND user_id = ?")
    .get(sessionId, userId) as { secret: string } | undefined;
  return row?.secret ?? null;
}

export function createZkSessionSecret(db: DatabaseSync, userId: string, sessionId: string): string {
  ensureZkTables(db);
  const secret = crypto.randomBytes(32).toString("base64");
  db.prepare("DELETE FROM zk_session_keys WHERE session_id = ?").run(sessionId);
  db.prepare("INSERT INTO zk_session_keys (session_id, user_id, secret) VALUES (?, ?, ?)").run(
    sessionId,
    userId,
    secret
  );
  return secret;
}

/** Drops session halves of signed-out or expired sessions. */
export function pruneZkSessionSecrets(db: DatabaseSync): void {
  ensureZkTables(db);
  db.prepare(
    `DELETE FROM zk_session_keys WHERE NOT EXISTS (
       SELECT 1 FROM sessions s WHERE s.id = zk_session_keys.session_id AND s.revoked_at IS NULL
     )`
  ).run();
}

// ---------- Sealing stored mail ----------

const publicKeyCache = new Map<string, { armored: string; key: openpgp.Key }>();
async function publicKeyFor(db: DatabaseSync, userId: string): Promise<openpgp.Key | null> {
  const keys = getZkKeys(db, userId);
  if (!keys) return null;
  const cached = publicKeyCache.get(userId);
  if (cached && cached.armored === keys.publicKey) return cached.key;
  const key = await openpgp.readKey({ armoredKey: keys.publicKey });
  publicKeyCache.set(userId, { armored: keys.publicKey, key });
  return key;
}

export async function encryptTextForKey(key: openpgp.Key, text: string): Promise<string> {
  return (await openpgp.encrypt({
    message: await openpgp.createMessage({ text }),
    encryptionKeys: key,
  })) as string;
}

export async function encryptBytesForKey(key: openpgp.Key, data: Uint8Array): Promise<Uint8Array> {
  return (await openpgp.encrypt({
    message: await openpgp.createMessage({ binary: data }),
    encryptionKeys: key,
    format: "binary",
  })) as Uint8Array;
}

function blobForUser(db: DatabaseSync, userId: string) {
  const org = db
    .prepare("SELECT o.data_region FROM users u LEFT JOIN organisations o ON o.id = u.org_id WHERE u.id = ?")
    .get(userId) as { data_region?: string | null } | undefined;
  return org?.data_region ? getBlobStorage(normalizeDataRegion(org.data_region)) : getBlobStorage();
}

/**
 * Encrypts one stored message of a zero-knowledge mailbox and removes the
 * readable copies. Safe to call again: a draft edited after sealing is sealed
 * once more. Returns true when something was sealed.
 */
export async function sealMessage(db: DatabaseSync, messageId: string): Promise<boolean> {
  ensureZkTables(db);
  const row = db
    .prepare(
      `SELECT id, user_id, COALESCE(shared_alias_id, '') AS shared_alias_id, text_body, html_body, snippet,
              COALESCE(raw_storage_key, '') AS raw_storage_key
       FROM messages WHERE id = ?`
    )
    .get(messageId) as
    | {
        id: string;
        user_id: string;
        shared_alias_id: string;
        text_body: string;
        html_body: string;
        snippet: string;
        raw_storage_key: string;
      }
    | undefined;
  if (!row || row.shared_alias_id) return false;
  const key = await publicKeyFor(db, row.user_id);
  if (!key) return false;
  // A send still waiting to retry reads this message's stored attachments; seal after it.
  const waiting = db
    .prepare("SELECT 1 AS ok FROM outbound_queue WHERE sent_message_id = ? AND status IN ('pending', 'processing')")
    .get(messageId);
  if (waiting) return false;

  const existing = db
    .prepare("SELECT raw_sealed FROM zk_messages WHERE message_id = ?")
    .get(messageId) as { raw_sealed: number } | undefined;
  const hasReadableBody = Boolean(row.text_body || row.html_body || row.snippet);
  let changed = false;

  if (!existing || hasReadableBody) {
    const payload = await encryptTextForKey(
      key,
      JSON.stringify({ v: 1, text: row.text_body || "", html: row.html_body || "", snippet: row.snippet || "" })
    );
    // Only clear the copy we encrypted: a draft saved meanwhile is sealed next round.
    const res = db
      .prepare(
        `UPDATE messages SET text_body = '', html_body = '', snippet = ''
         WHERE id = ? AND text_body = ? AND html_body = ? AND snippet = ?`
      )
      .run(messageId, row.text_body, row.html_body, row.snippet) as { changes?: number | bigint };
    if (Number(res.changes ?? 0) === 0) return false;
    if (existing) {
      db.prepare("UPDATE zk_messages SET payload = ?, sealed_at = datetime('now') WHERE message_id = ?").run(
        payload,
        messageId
      );
    } else {
      db.prepare("INSERT INTO zk_messages (message_id, user_id, payload) VALUES (?, ?, ?)").run(
        messageId,
        row.user_id,
        payload
      );
    }
    changed = true;
  }

  const blob = blobForUser(db, row.user_id);
  const readBlob = getBlobStorage();

  // The original .eml: written under a new name, then swapped, so a crash
  // halfway never leaves a file encrypted twice.
  if (row.raw_storage_key && !Number(existing?.raw_sealed ?? 0)) {
    const raw = await readBlob.get(row.raw_storage_key).catch(() => null);
    if (raw) {
      const sealedKey = `${row.raw_storage_key}.zk`;
      await blob.put(sealedKey, Buffer.from(await encryptBytesForKey(key, raw)), "application/pgp-encrypted");
      db.prepare("UPDATE messages SET raw_storage_key = ? WHERE id = ?").run(sealedKey, messageId);
      await readBlob.delete(row.raw_storage_key).catch(() => {});
    }
    db.prepare("UPDATE zk_messages SET raw_sealed = 1 WHERE message_id = ?").run(messageId);
    changed = true;
  }

  const atts = db
    .prepare(
      `SELECT a.id, a.storage_key, a.content_base64 FROM attachments a
       WHERE a.message_id = ? AND NOT EXISTS (SELECT 1 FROM zk_attachments z WHERE z.attachment_id = a.id)`
    )
    .all(messageId) as Array<{ id: string; storage_key: string | null; content_base64: string | null }>;
  for (const att of atts) {
    let data: Buffer | null = null;
    if (att.storage_key) data = await readBlob.get(att.storage_key).catch(() => null);
    if (!data && att.content_base64) data = Buffer.from(att.content_base64, "base64");
    if (data) {
      const sealedKey = `attachments/${messageId}/${att.id}.zk`;
      await blob.put(sealedKey, Buffer.from(await encryptBytesForKey(key, data)), "application/pgp-encrypted");
      db.prepare("UPDATE attachments SET storage_key = ?, content_base64 = '' WHERE id = ?").run(sealedKey, att.id);
      if (att.storage_key && att.storage_key !== sealedKey) {
        await readBlob.delete(att.storage_key).catch(() => {});
      }
    }
    db.prepare("INSERT OR IGNORE INTO zk_attachments (attachment_id, message_id) VALUES (?, ?)").run(
      att.id,
      messageId
    );
    changed = true;
  }
  return changed;
}

/** Seals a message if its mailbox is in zero-knowledge mode; never throws. */
export async function sealIfZk(db: DatabaseSync, userId: string, messageId: string): Promise<void> {
  try {
    if (!isZkEnabled(db, userId)) return;
    await sealMessage(db, messageId);
  } catch (err) {
    // The worker sweep retries anything left readable.
    console.warn("[Zinq ZK] seal deferred:", err);
  }
}

/**
 * Finds stored mail of zero-knowledge mailboxes that is still readable (old
 * mail after switching on, drafts edited, anything a code path stored without
 * calling sealIfZk) and seals it. Runs from the worker.
 */
export async function sealPendingMessages(db: DatabaseSync, limit = 50): Promise<number> {
  ensureZkTables(db);
  const rows = db
    .prepare(
      `SELECT m.id FROM messages m
       JOIN zk_keys k ON k.user_id = m.user_id
       LEFT JOIN zk_messages z ON z.message_id = m.id
       WHERE COALESCE(m.shared_alias_id, '') = ''
         AND NOT EXISTS (
           SELECT 1 FROM outbound_queue q WHERE q.sent_message_id = m.id AND q.status IN ('pending', 'processing')
         )
         AND (
           z.message_id IS NULL
           OR m.text_body != '' OR m.html_body != '' OR m.snippet != ''
           OR (z.raw_sealed = 0 AND COALESCE(m.raw_storage_key, '') != '')
           OR EXISTS (
             SELECT 1 FROM attachments a WHERE a.message_id = m.id
               AND NOT EXISTS (SELECT 1 FROM zk_attachments za WHERE za.attachment_id = a.id)
           )
         )
       LIMIT ?`
    )
    .all(limit) as Array<{ id: string }>;
  let sealed = 0;
  for (const r of rows) {
    try {
      if (await sealMessage(db, r.id)) sealed++;
    } catch (err) {
      console.warn("[Zinq ZK] could not seal", r.id, err);
    }
  }
  return sealed;
}

/** Sealed payloads and attachment flags for the webmail, by message id. */
export function getZkPayloads(db: DatabaseSync, messageIds: string[]): Map<string, string> {
  ensureZkTables(db);
  const out = new Map<string, string>();
  if (!messageIds.length) return out;
  const placeholders = messageIds.map(() => "?").join(",");
  for (const r of db
    .prepare(`SELECT message_id, payload FROM zk_messages WHERE message_id IN (${placeholders})`)
    .all(...messageIds) as Array<{ message_id: string; payload: string }>) {
    out.set(r.message_id, r.payload);
  }
  return out;
}

export function isAttachmentSealed(db: DatabaseSync, attachmentId: string): boolean {
  ensureZkTables(db);
  return Boolean(db.prepare("SELECT 1 AS ok FROM zk_attachments WHERE attachment_id = ?").get(attachmentId));
}

export function sealedAttachmentIds(db: DatabaseSync, messageId: string): Set<string> {
  ensureZkTables(db);
  return new Set(
    (db.prepare("SELECT attachment_id FROM zk_attachments WHERE message_id = ?").all(messageId) as Array<{
      attachment_id: string;
    }>).map((r) => r.attachment_id)
  );
}
