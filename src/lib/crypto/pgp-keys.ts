import crypto from "node:crypto";
import * as openpgp from "openpgp";
import { simpleParser, type Attachment } from "mailparser";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import { getJwtSecret } from "../auth";
import { computeWkdHash } from "./pgp";
import { isSafePublicUrl } from "../ssrf";

/**
 * Easy PGP: one switch per mailbox.
 *
 * Turning it on makes an OpenPGP key pair on the server. The public key is
 * published (Web Key Directory, Autocrypt header on every message sent) so
 * other people's mail apps can encrypt to it. The private key is stored
 * wrapped with a server key, so webmail can open encrypted mail and search
 * keeps working. This protects mail on its way between providers; it is not
 * zero-access encryption, and the public pages must not say it is.
 */

const WRAP_INFO = "zinq-pgp-private-key-v1";

function wrapKey(): Buffer {
  // Derived from the server's session secret; changing ZINQ_JWT_SECRET makes
  // stored PGP keys unreadable, so it must never be rotated casually.
  const secret = Buffer.from(getJwtSecret());
  return Buffer.from(crypto.hkdfSync("sha256", secret, Buffer.alloc(0), WRAP_INFO, 32));
}

export function sealPrivateKey(armored: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", wrapKey(), iv);
  const enc = Buffer.concat([cipher.update(armored, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `zq1:${Buffer.concat([iv, tag, enc]).toString("base64")}`;
}

export function openPrivateKey(sealed: string): string {
  if (!sealed.startsWith("zq1:")) throw new Error("Unknown key format");
  const buf = Buffer.from(sealed.slice(4), "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", wrapKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

const readyDbs = new WeakSet<object>();
export function ensurePgpTables(db: DatabaseSync): void {
  if (readyDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS pgp_settings (
      user_id TEXT PRIMARY KEY,
      auto_encrypt INTEGER NOT NULL DEFAULT 1,
      autocrypt INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS pgp_contact_keys (
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      public_key_armored TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, email)
    );
    CREATE TABLE IF NOT EXISTS message_pgp (
      message_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      signer_fingerprint TEXT NOT NULL DEFAULT ''
    );
  `);
  readyDbs.add(db);
}

export interface MailboxPgp {
  keyId: string;
  email: string;
  fingerprint: string;
  publicKeyArmored: string;
  hasPrivateKey: boolean;
  autoEncrypt: boolean;
  autocrypt: boolean;
  createdAt: string;
}

/** The mailbox's own key (the one Zinq made, or a public key the person pasted). */
export function getMailboxPgp(db: DatabaseSync, userId: string): MailboxPgp | null {
  ensurePgpTables(db);
  const row = db
    .prepare(
      `SELECT id, email, fingerprint, public_key_armored, private_key_encrypted, created_at
       FROM pgp_keys WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1`
    )
    .get(userId) as
    | {
        id: string;
        email: string;
        fingerprint: string;
        public_key_armored: string;
        private_key_encrypted: string;
        created_at: string;
      }
    | undefined;
  if (!row) return null;
  const s = db
    .prepare("SELECT auto_encrypt, autocrypt FROM pgp_settings WHERE user_id = ?")
    .get(userId) as { auto_encrypt: number; autocrypt: number } | undefined;
  return {
    keyId: row.id,
    email: row.email,
    fingerprint: row.fingerprint,
    publicKeyArmored: row.public_key_armored,
    hasPrivateKey: row.private_key_encrypted.startsWith("zq1:"),
    autoEncrypt: s ? Boolean(s.auto_encrypt) : true,
    autocrypt: s ? Boolean(s.autocrypt) : true,
    createdAt: row.created_at,
  };
}

export async function turnOnPgp(
  db: DatabaseSync,
  user: { id: string; email: string; name?: string | null }
): Promise<MailboxPgp> {
  ensurePgpTables(db);
  const existing = getMailboxPgp(db, user.id);
  if (existing?.hasPrivateKey) return existing;

  const email = user.email.toLowerCase();
  const { privateKey, publicKey } = await openpgp.generateKey({
    type: "ecc",
    curve: "curve25519Legacy",
    userIDs: [{ name: user.name || undefined, email }],
    format: "armored",
  });
  const pub = await openpgp.readKey({ armoredKey: publicKey });
  const fingerprint = pub.getFingerprint().toUpperCase();

  db.prepare("DELETE FROM pgp_keys WHERE user_id = ?").run(user.id);
  db.prepare(
    `INSERT INTO pgp_keys (id, user_id, email, fingerprint, public_key_armored, private_key_encrypted, is_primary, wkd_published)
     VALUES (?, ?, ?, ?, ?, ?, 1, 1)`
  ).run(crypto.randomUUID(), user.id, email, fingerprint, publicKey, sealPrivateKey(privateKey));
  setPgpSettings(db, user.id, { autoEncrypt: true, autocrypt: true });
  return getMailboxPgp(db, user.id)!;
}

/** Publishes a public key the person holds the private key for (Zinq can't decrypt). */
export async function importOwnPublicKey(
  db: DatabaseSync,
  user: { id: string; email: string },
  armoredKey: string
): Promise<MailboxPgp> {
  ensurePgpTables(db);
  const key = await openpgp.readKey({ armoredKey }).catch(() => {
    throw new Error("That doesn't look like a PGP public key.");
  });
  if (key.isPrivate()) throw new Error("Paste your public key, not your private key.");
  await key.getEncryptionKey().catch(() => {
    throw new Error("This key can't be used for encryption.");
  });
  const email = user.email.toLowerCase();
  if (!key.getUserIDs().some((u) => u.toLowerCase().includes(email))) {
    throw new Error(`The key must include your address ${email}.`);
  }
  db.prepare("DELETE FROM pgp_keys WHERE user_id = ?").run(user.id);
  db.prepare(
    `INSERT INTO pgp_keys (id, user_id, email, fingerprint, public_key_armored, private_key_encrypted, is_primary, wkd_published)
     VALUES (?, ?, ?, ?, ?, '', 1, 1)`
  ).run(crypto.randomUUID(), user.id, email, key.getFingerprint().toUpperCase(), key.armor());
  return getMailboxPgp(db, user.id)!;
}

export function turnOffPgp(db: DatabaseSync, userId: string): void {
  ensurePgpTables(db);
  db.prepare("DELETE FROM pgp_keys WHERE user_id = ?").run(userId);
  db.prepare("DELETE FROM pgp_settings WHERE user_id = ?").run(userId);
}

export function setPgpSettings(
  db: DatabaseSync,
  userId: string,
  s: { autoEncrypt?: boolean; autocrypt?: boolean }
): void {
  ensurePgpTables(db);
  const cur = db
    .prepare("SELECT auto_encrypt, autocrypt FROM pgp_settings WHERE user_id = ?")
    .get(userId) as { auto_encrypt: number; autocrypt: number } | undefined;
  const autoEncrypt = s.autoEncrypt ?? (cur ? Boolean(cur.auto_encrypt) : true);
  const autocrypt = s.autocrypt ?? (cur ? Boolean(cur.autocrypt) : true);
  if (cur) {
    db.prepare(
      "UPDATE pgp_settings SET auto_encrypt = ?, autocrypt = ?, updated_at = datetime('now') WHERE user_id = ?"
    ).run(autoEncrypt ? 1 : 0, autocrypt ? 1 : 0, userId);
  } else {
    db.prepare("INSERT INTO pgp_settings (user_id, auto_encrypt, autocrypt) VALUES (?, ?, ?)").run(
      userId,
      autoEncrypt ? 1 : 0,
      autocrypt ? 1 : 0
    );
  }
}

/** Private key for mail apps, locked with a passphrase the person chooses. */
export async function exportPrivateKey(
  db: DatabaseSync,
  userId: string,
  passphrase: string
): Promise<string> {
  const row = db
    .prepare(
      "SELECT private_key_encrypted FROM pgp_keys WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1"
    )
    .get(userId) as { private_key_encrypted: string } | undefined;
  if (!row?.private_key_encrypted.startsWith("zq1:")) throw new Error("No private key stored");
  const key = await openpgp.readPrivateKey({ armoredKey: openPrivateKey(row.private_key_encrypted) });
  const locked = await openpgp.encryptKey({ privateKey: key, passphrase });
  return locked.armor();
}

async function loadPrivateKeyForUser(
  db: DatabaseSync,
  userId: string
): Promise<openpgp.PrivateKey | null> {
  const row = db
    .prepare(
      "SELECT private_key_encrypted FROM pgp_keys WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1"
    )
    .get(userId) as { private_key_encrypted: string } | undefined;
  if (!row?.private_key_encrypted.startsWith("zq1:")) return null;
  return openpgp.readPrivateKey({ armoredKey: openPrivateKey(row.private_key_encrypted) });
}

// ---------------------------------------------------------------------------
// Recipient keys
// ---------------------------------------------------------------------------

export type KeySource = "zinq" | "saved" | "wkd";

async function fetchWkd(email: string): Promise<string | null> {
  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) return null;
  const hash = computeWkdHash(localPart);
  const urls = [
    `https://openpgpkey.${domain}/.well-known/openpgpkey/${domain}/hu/${hash}?l=${encodeURIComponent(localPart)}`,
    `https://${domain}/.well-known/openpgpkey/hu/${hash}?l=${encodeURIComponent(localPart)}`,
  ];
  for (const url of urls) {
    if (!(await isSafePublicUrl(url))) continue;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "error" });
      if (!res.ok) continue;
      const bin = new Uint8Array(await res.arrayBuffer());
      if (!bin.length || bin.length > 200_000) continue;
      const keys = await openpgp.readKeys({ binaryKeys: bin });
      const match = keys.find((k) =>
        k.getUserIDs().some((u) => u.toLowerCase().includes(`<${email}>`) || u.toLowerCase() === email)
      );
      const key = match || keys[0];
      if (key && (await key.getEncryptionKey().then(() => true, () => false))) return key.armor();
    } catch {
      // WKD miss or bad key
    }
  }
  return null;
}

const wkdCache = new Map<string, { at: number; armored: string | null }>();

/** Finds a usable public key for a recipient: a Zinq mailbox, a saved key, or WKD. */
export async function findRecipientKey(
  db: DatabaseSync,
  ownerUserId: string,
  email: string
): Promise<{ source: KeySource; armored: string } | null> {
  ensurePgpTables(db);
  const clean = email.trim().toLowerCase();
  const local = db
    .prepare(
      "SELECT public_key_armored FROM pgp_keys WHERE LOWER(email) = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1"
    )
    .get(clean) as { public_key_armored: string } | undefined;
  if (local) return { source: "zinq", armored: local.public_key_armored };

  const saved = db
    .prepare("SELECT public_key_armored FROM pgp_contact_keys WHERE user_id = ? AND email = ?")
    .get(ownerUserId, clean) as { public_key_armored: string } | undefined;
  if (saved) return { source: "saved", armored: saved.public_key_armored };

  const cached = wkdCache.get(clean);
  if (cached && Date.now() - cached.at < 6 * 3600_000) {
    return cached.armored ? { source: "wkd", armored: cached.armored } : null;
  }
  const armored = await fetchWkd(clean);
  wkdCache.set(clean, { at: Date.now(), armored });
  return armored ? { source: "wkd", armored } : null;
}

/** Saves a key someone sent us in an Autocrypt header, so replies can be encrypted. */
export async function saveAutocryptKey(
  db: DatabaseSync,
  ownerUserId: string,
  fromEmail: string,
  headerValue: string
): Promise<void> {
  ensurePgpTables(db);
  const attrs = new Map<string, string>();
  for (const part of headerValue.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    attrs.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
  }
  const addr = (attrs.get("addr") || "").toLowerCase();
  const keydata = (attrs.get("keydata") || "").replace(/\s+/g, "");
  if (!addr || addr !== fromEmail.toLowerCase() || !keydata || keydata.length > 20_000) return;
  try {
    const key = await openpgp.readKey({ binaryKey: Buffer.from(keydata, "base64") });
    await key.getEncryptionKey();
    const fp = key.getFingerprint().toUpperCase();
    const armored = key.armor();
    db.prepare("DELETE FROM pgp_contact_keys WHERE user_id = ? AND email = ?").run(ownerUserId, addr);
    db.prepare(
      "INSERT INTO pgp_contact_keys (user_id, email, fingerprint, public_key_armored) VALUES (?, ?, ?, ?)"
    ).run(ownerUserId, addr, fp, armored);
  } catch {
    // ignore unusable keys
  }
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export function autocryptHeaderFor(armoredPublicKey: string, email: string): string {
  const b64 = armoredPublicKey
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("-----") && !l.startsWith("=") && !l.includes(": "))
    .join("");
  return `addr=${email}; prefer-encrypt=mutual; keydata=${b64}`;
}

export interface OutgoingPgpPlan {
  autocrypt?: string;
  /** Public keys of every recipient plus the sender: set only when all recipients have one. */
  encryptTo?: string[];
  signingKey?: openpgp.PrivateKey;
}

export async function planOutgoingPgp(
  fromEmail: string,
  recipients: string[]
): Promise<OutgoingPgpPlan> {
  const db = getDb();
  ensurePgpTables(db);
  const owner = db
    .prepare("SELECT user_id FROM pgp_keys WHERE LOWER(email) = ? ORDER BY is_primary DESC LIMIT 1")
    .get(fromEmail.toLowerCase()) as { user_id: string } | undefined;
  if (!owner) return {};
  const mine = getMailboxPgp(db, owner.user_id);
  if (!mine?.hasPrivateKey) return {};

  const plan: OutgoingPgpPlan = {};
  if (mine.autocrypt) plan.autocrypt = autocryptHeaderFor(mine.publicKeyArmored, mine.email);
  if (!mine.autoEncrypt || recipients.length === 0) return plan;

  const keys: string[] = [];
  for (const r of recipients) {
    const k = await findRecipientKey(db, owner.user_id, r);
    if (!k) return plan;
    keys.push(k.armored);
  }
  plan.encryptTo = [...keys, mine.publicKeyArmored];
  plan.signingKey = (await loadPrivateKeyForUser(db, owner.user_id)) || undefined;
  return plan;
}

/**
 * Wraps a finished MIME message (headers + body) into PGP/MIME (RFC 3156).
 * The inner part keeps the original content headers; the outer headers keep
 * routing headers, with the subject left readable for mail apps.
 */
export async function encryptMimeMessage(
  raw: Buffer,
  plan: Required<Pick<OutgoingPgpPlan, "encryptTo">> & { signingKey?: openpgp.PrivateKey }
): Promise<Buffer> {
  const text = raw.toString("utf8");
  const split = text.search(/\r?\n\r?\n/);
  const headerText = split === -1 ? text : text.slice(0, split);
  const body = split === -1 ? "" : text.slice(split).replace(/^\r?\n\r?\n/, "");
  const lines = headerText.replace(/\r?\n(?=[ \t])/g, "\u0000").split(/\r?\n/);
  const outer: string[] = [];
  const inner: string[] = [];
  for (const l of lines) {
    const name = l.slice(0, l.indexOf(":")).toLowerCase();
    const restored = l.replace(/\u0000/g, "\r\n");
    if (name.startsWith("content-")) inner.push(restored);
    else if (name !== "mime-version") outer.push(restored);
  }
  const innerEntity = `${inner.join("\r\n")}\r\n\r\n${body}`;

  const encryptionKeys = await Promise.all(
    plan.encryptTo.map((armoredKey) => openpgp.readKey({ armoredKey }))
  );
  const armored = await openpgp.encrypt({
    message: await openpgp.createMessage({ text: innerEntity }),
    encryptionKeys,
    ...(plan.signingKey ? { signingKeys: plan.signingKey } : {}),
  });

  const boundary = `zinq-pgp-${crypto.randomBytes(12).toString("hex")}`;
  const out = [
    ...outer,
    "MIME-Version: 1.0",
    `Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="${boundary}"`,
    "",
    "This is an OpenPGP/MIME encrypted message (RFC 4880 and 3156)",
    `--${boundary}`,
    "Content-Type: application/pgp-encrypted",
    "Content-Description: PGP/MIME version identification",
    "",
    "Version: 1",
    "",
    `--${boundary}`,
    'Content-Type: application/octet-stream; name="encrypted.asc"',
    "Content-Description: OpenPGP encrypted message",
    'Content-Disposition: inline; filename="encrypted.asc"',
    "",
    String(armored).replace(/\r?\n/g, "\r\n"),
    `--${boundary}--`,
    "",
  ].join("\r\n");
  return Buffer.from(out, "utf8");
}

// ---------------------------------------------------------------------------
// Receiving
// ---------------------------------------------------------------------------

export function findEncryptedPayload(parsed: {
  text?: string;
  attachments?: Attachment[];
}): { kind: "mime" | "inline"; armored: string } | null {
  for (const a of parsed.attachments || []) {
    if (a.contentType === "application/pgp-encrypted") continue;
    const head = a.content.subarray(0, 64).toString("latin1");
    if (head.includes("-----BEGIN PGP MESSAGE-----")) {
      return { kind: "mime", armored: a.content.toString("utf8") };
    }
  }
  const t = (parsed.text || "").trim();
  if (t.startsWith("-----BEGIN PGP MESSAGE-----") && t.includes("-----END PGP MESSAGE-----")) {
    return { kind: "inline", armored: t };
  }
  return null;
}

export interface DecryptedMail {
  /** The opened MIME entity (or plain text for inline PGP). */
  inner: string;
  textBody: string;
  htmlBody: string;
  attachments: Attachment[];
  signed: boolean;
  signerFingerprint: string;
}

export async function decryptIncoming(
  db: DatabaseSync,
  userId: string,
  payload: { kind: "mime" | "inline"; armored: string },
  senderKeyArmored?: string
): Promise<DecryptedMail | null> {
  const key = await loadPrivateKeyForUser(db, userId);
  if (!key) return null;
  try {
    const message = await openpgp.readMessage({ armoredMessage: payload.armored });
    const verificationKeys = senderKeyArmored
      ? [await openpgp.readKey({ armoredKey: senderKeyArmored })]
      : undefined;
    const res = await openpgp.decrypt({
      message,
      decryptionKeys: key,
      ...(verificationKeys ? { verificationKeys } : {}),
    });
    let signed = false;
    let signerFingerprint = "";
    if (verificationKeys && res.signatures.length) {
      try {
        await res.signatures[0].verified;
        signed = true;
        signerFingerprint = verificationKeys[0].getFingerprint().toUpperCase();
      } catch {
        signed = false;
      }
    }
    const data = String(res.data);
    if (payload.kind === "inline") {
      return { inner: data, textBody: data, htmlBody: "", attachments: [], signed, signerFingerprint };
    }
    const inner = await simpleParser(Buffer.from(data, "utf8"));
    return {
      inner: data,
      textBody: inner.text || "",
      htmlBody: typeof inner.html === "string" ? inner.html : "",
      attachments: inner.attachments || [],
      signed,
      signerFingerprint,
    };
  } catch (err) {
    console.warn("[Zinq PGP] could not decrypt message:", err instanceof Error ? err.message : err);
    return null;
  }
}

export function saveMessagePgp(
  db: DatabaseSync,
  messageId: string,
  status: "decrypted" | "decrypted_signed" | "encrypted_no_key",
  signerFingerprint = ""
): void {
  ensurePgpTables(db);
  db.prepare("DELETE FROM message_pgp WHERE message_id = ?").run(messageId);
  db.prepare(
    "INSERT INTO message_pgp (message_id, status, signer_fingerprint) VALUES (?, ?, ?)"
  ).run(messageId, status, signerFingerprint);
}

export function getMessagePgp(
  db: DatabaseSync,
  messageId: string
): { status: string; signerFingerprint: string } | null {
  ensurePgpTables(db);
  const row = db
    .prepare("SELECT status, signer_fingerprint FROM message_pgp WHERE message_id = ?")
    .get(messageId) as { status: string; signer_fingerprint: string } | undefined;
  return row ? { status: row.status, signerFingerprint: row.signer_fingerprint } : null;
}

/**
 * Rebuilds the stored copy of an opened message: the original routing headers
 * with the decrypted content, so mail apps over IMAP show it like webmail does.
 */
export function rebuildOpenedRaw(
  raw: Buffer,
  opened: DecryptedMail,
  kind: "mime" | "inline"
): Buffer {
  const text = raw.toString("utf8");
  const split = text.search(/\r?\n\r?\n/);
  const headerText = split === -1 ? text : text.slice(0, split);
  const lines = headerText.replace(/\r?\n(?=[ \t])/g, "\u0000").split(/\r?\n/);
  const keep = lines
    .filter((l) => !l.toLowerCase().startsWith("content-"))
    .map((l) => l.replace(/\u0000/g, "\r\n"));
  keep.push("X-Zinq-PGP: opened");
  if (kind === "inline") {
    return Buffer.from(
      `${keep.join("\r\n")}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${opened.inner}`,
      "utf8"
    );
  }
  const inner = opened.inner.replace(/^\r?\n/, "");
  const sep = inner.search(/\r?\n\r?\n/);
  const innerHeaders = sep === -1 ? "" : inner.slice(0, sep);
  const innerBody = sep === -1 ? inner : inner.slice(sep).replace(/^\r?\n\r?\n/, "");
  const contentHeaders = innerHeaders
    .replace(/\r?\n(?=[ \t])/g, "\u0000")
    .split(/\r?\n/)
    .filter((l) => l.toLowerCase().startsWith("content-"))
    .map((l) => l.replace(/\u0000/g, "\r\n"));
  return Buffer.from(
    `${[...keep, ...contentHeaders].join("\r\n")}\r\n\r\n${innerBody}`,
    "utf8"
  );
}
