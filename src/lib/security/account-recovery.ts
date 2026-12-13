import crypto from "node:crypto";
import { getDb } from "@/lib/db";

const WORDS = [
  "anchor", "apricot", "arrow", "atlas", "autumn", "bamboo", "beacon", "berry",
  "birch", "blossom", "breeze", "bridge", "brook", "canyon", "cedar", "cherry",
  "cinder", "circle", "clover", "cobalt", "comet", "copper", "coral", "cosmos",
  "crane", "creek", "crest", "crystal", "cypress", "dawn", "delta", "desert",
  "dolphin", "drift", "dusk", "eagle", "echo", "ember", "emerald", "falcon",
  "feather", "fern", "field", "fjord", "flame", "flint", "forest", "forge",
  "frost", "garden", "glacier", "glen", "granite", "grove", "harbor", "harvest",
  "haven", "hazel", "horizon", "island", "ivory", "jade", "jasmine", "jasper",
  "juniper", "kestrel", "lagoon", "lantern", "lark", "laurel", "lemon", "lichen",
  "linen", "lotus", "lunar", "maple", "marble", "meadow", "mercury", "mesa",
  "mist", "monarch", "moss", "nebula", "nectar", "north", "oak", "oasis",
  "obsidian", "olive", "onyx", "opal", "orbit", "orchid", "oriole", "osprey",
  "otter", "palm", "pebble", "pelican", "pepper", "petal", "phoenix", "pine",
  "plume", "polar", "pond", "poplar", "prism", "quartz", "rain", "raven",
  "reed", "ridge", "ripple", "river", "robin", "rose", "ruby", "sage",
  "sand", "sapphire", "scarlet", "sequoia", "shell", "sierra", "silver", "slate",
];

let ensured = false;
function ensureRecoveryTables() {
  if (ensured) return;
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_recovery_phrases (
      user_id TEXT PRIMARY KEY,
      phrase_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT
    );
  `);
  ensured = true;
}

function normalizePhrase(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, " ");
}

function sha256Hex(val: string): string {
  return crypto.createHash("sha256").update(val).digest("hex");
}

function hashPhrase(phrase: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(normalizePhrase(phrase), salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyPhraseHash(phrase: string, stored: string): boolean {
  const normalized = normalizePhrase(phrase);
  if (stored.startsWith("scrypt:")) {
    const parts = stored.split(":");
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(normalized, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  }
  const given = Buffer.from(sha256Hex(normalized));
  const expected = Buffer.from(stored);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export function generateRecoveryPhrase(): string {
  const bytes = crypto.randomBytes(12);
  const picked: string[] = [];
  for (let i = 0; i < 12; i++) {
    picked.push(WORDS[bytes[i] % WORDS.length]);
  }
  return picked.join(" ");
}

export function setUserRecoveryPhrase(userId: string, phrase: string): void {
  ensureRecoveryTables();
  const db = getDb();
  const hash = hashPhrase(phrase);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO user_recovery_phrases (user_id, phrase_hash, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       phrase_hash = excluded.phrase_hash,
       created_at = excluded.created_at`
  ).run(userId, hash, now);
}

export function hasUserRecoveryPhrase(userId: string): boolean {
  ensureRecoveryTables();
  const db = getDb();
  const row = db
    .prepare("SELECT user_id FROM user_recovery_phrases WHERE user_id = ?")
    .get(userId);
  return Boolean(row);
}

export function verifyUserRecoveryPhrase(userId: string, phrase: string): boolean {
  ensureRecoveryTables();
  const db = getDb();
  const row = db
    .prepare("SELECT phrase_hash FROM user_recovery_phrases WHERE user_id = ?")
    .get(userId) as { phrase_hash: string } | undefined;
  if (!row) return false;
  return verifyPhraseHash(phrase, row.phrase_hash);
}

export function createPasswordResetToken(userId: string): string {
  ensureRecoveryTables();
  const db = getDb();
  const token = crypto.randomBytes(32).toString("hex");
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  db.prepare(
    `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at)
     VALUES (?, ?, ?, ?, NULL)`
  ).run(id, userId, sha256Hex(token), expiresAt);
  return token;
}

/**
 * Who a still-valid reset link belongs to, without using it up. Lets the reset
 * form refuse a password that breaks the organisation's rules and still let
 * the person try again with the same link.
 */
export function peekPasswordResetTokenUser(token: string): string | null {
  ensureRecoveryTables();
  const row = getDb()
    .prepare("SELECT user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?")
    .get(sha256Hex(token.trim())) as { user_id: string; expires_at: string; used_at: string | null } | undefined;
  if (!row || row.used_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row.user_id;
}

export function consumePasswordResetToken(token: string): string | null {
  ensureRecoveryTables();
  const db = getDb();
  const hash = sha256Hex(token.trim());
  const row = db
    .prepare(
      `SELECT id, user_id, expires_at, used_at
       FROM password_reset_tokens
       WHERE token_hash = ?`
    )
    .get(hash) as
    | { id: string; user_id: string; expires_at: string; used_at: string | null }
    | undefined;

  if (!row || row.used_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;

  const updated = db
    .prepare("UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL")
    .run(new Date().toISOString(), row.id);
  if (!updated.changes) return null;
  return row.user_id;
}
