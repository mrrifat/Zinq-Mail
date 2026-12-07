import crypto from "node:crypto";
import { getDb, getDbAdapter } from "../db";

/**
 * Pending forwarding-address verifications. Kept in the database (not in
 * memory) so codes survive restarts and work across web replicas.
 * Forwarding only starts once the code is confirmed: users.forward_to is
 * written by confirmForwardingCode, never when the code is requested.
 */
const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_WRONG_CODES = 5;

let tableReady = false;
function ensureTable() {
  if (tableReady) return;
  getDbAdapter().execRaw(`
    CREATE TABLE IF NOT EXISTS forwarding_verifications (
      user_id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at BIGINT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0
    )
  `);
  tableReady = true;
}

function hashCode(userId: string, code: string): string {
  return crypto.createHash("sha256").update(`${userId}:${code}`).digest("hex");
}

export function createForwardingCode(userId: string, email: string): string {
  ensureTable();
  const code = String(crypto.randomInt(100000, 1000000));
  getDb()
    .prepare(
      `INSERT INTO forwarding_verifications (user_id, email, code_hash, expires_at, attempts)
       VALUES (?, ?, ?, ?, 0)
       ON CONFLICT(user_id) DO UPDATE SET
         email = excluded.email,
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         attempts = 0`
    )
    .run(userId, email.toLowerCase(), hashCode(userId, code), Date.now() + CODE_TTL_MS);
  return code;
}

/** Returns true and activates forwarding when the code matches. */
export function confirmForwardingCode(
  userId: string,
  email: string,
  code: string
): boolean {
  ensureTable();
  const db = getDb();
  const row = db
    .prepare(
      "SELECT email, code_hash, expires_at, attempts FROM forwarding_verifications WHERE user_id = ?"
    )
    .get(userId) as
    | { email: string; code_hash: string; expires_at: number; attempts: number }
    | undefined;

  if (!row) return false;
  if (Number(row.expires_at) < Date.now() || Number(row.attempts) >= MAX_WRONG_CODES) {
    db.prepare("DELETE FROM forwarding_verifications WHERE user_id = ?").run(userId);
    return false;
  }

  const expected = Buffer.from(row.code_hash, "hex");
  const actual = Buffer.from(hashCode(userId, code.trim()), "hex");
  const ok =
    row.email === email.toLowerCase() &&
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);

  if (!ok) {
    db.prepare(
      "UPDATE forwarding_verifications SET attempts = forwarding_verifications.attempts + 1 WHERE user_id = ?"
    ).run(userId);
    return false;
  }

  db.prepare("UPDATE users SET forward_to = ? WHERE id = ?").run(row.email, userId);
  db.prepare("DELETE FROM forwarding_verifications WHERE user_id = ?").run(userId);
  return true;
}
