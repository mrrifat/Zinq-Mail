import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

let ensured = false;

export function ensureRecoveryCodesTable(db: DatabaseSync): void {
  if (ensured) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS totp_recovery_codes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_totp_recovery_user ON totp_recovery_codes(user_id);
  `);
  ensured = true;
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function hashRecoveryCode(userId: string, normalizedCode: string): string {
  return crypto
    .createHash("sha256")
    .update(`${userId}:${normalizedCode}`)
    .digest("hex");
}

function makeCode(): string {
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

/**
 * Replaces any existing 2FA recovery codes for `userId` with `count` fresh
 * single-use codes and returns the plaintext codes once.
 */
export function generateRecoveryCodes(
  db: DatabaseSync,
  userId: string,
  count = 10
): string[] {
  ensureRecoveryCodesTable(db);
  db.prepare("DELETE FROM totp_recovery_codes WHERE user_id = ?").run(userId);

  const now = new Date().toISOString();
  const codes: string[] = [];
  const insert = db.prepare(
    "INSERT INTO totp_recovery_codes (id, user_id, code_hash, used_at, created_at) VALUES (?, ?, ?, NULL, ?)"
  );

  for (let i = 0; i < count; i++) {
    const code = makeCode();
    codes.push(code);
    insert.run(
      crypto.randomUUID(),
      userId,
      hashRecoveryCode(userId, normalizeRecoveryCode(code)),
      now
    );
  }

  return codes;
}

/**
 * Verifies a 2FA recovery code for `userId` and atomically marks it used.
 * Returns true only if an unused code matched and was consumed.
 */
export function verifyAndConsumeRecoveryCode(
  db: DatabaseSync,
  userId: string,
  rawCode: string
): boolean {
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length < 8) return false;

  ensureRecoveryCodesTable(db);
  const candidateHash = hashRecoveryCode(userId, normalized);
  const candidateBuf = Buffer.from(candidateHash, "hex");

  const rows = db
    .prepare(
      "SELECT id, code_hash FROM totp_recovery_codes WHERE user_id = ? AND used_at IS NULL"
    )
    .all(userId) as Array<{ id: string; code_hash: string }>;

  for (const row of rows) {
    const rowBuf = Buffer.from(row.code_hash, "hex");
    if (
      rowBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(rowBuf, candidateBuf)
    ) {
      const res = db
        .prepare(
          "UPDATE totp_recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL"
        )
        .run(new Date().toISOString(), row.id);
      return Number(res.changes ?? 0) > 0;
    }
  }

  return false;
}

export function countRemainingRecoveryCodes(
  db: DatabaseSync,
  userId: string
): number {
  ensureRecoveryCodesTable(db);
  const row = db
    .prepare(
      "SELECT COUNT(*) AS count FROM totp_recovery_codes WHERE user_id = ? AND used_at IS NULL"
    )
    .get(userId) as { count: number } | undefined;
  return Number(row?.count ?? 0);
}

export function deleteRecoveryCodes(db: DatabaseSync, userId: string): void {
  ensureRecoveryCodesTable(db);
  db.prepare("DELETE FROM totp_recovery_codes WHERE user_id = ?").run(userId);
}
