import type { DatabaseSync } from "node:sqlite";

export function isEmailSuppressed(db: DatabaseSync, email: string): boolean {
  const clean = email.trim().toLowerCase();
  if (!clean) return false;
  const row = db
    .prepare("SELECT 1 FROM suppressions WHERE email = ?")
    .get(clean);
  return Boolean(row);
}

export function addSuppression(
  db: DatabaseSync,
  email: string,
  reason = "bounce",
  source = "mailgun"
) {
  const clean = email.trim().toLowerCase();
  if (!clean) return;
  db.prepare(
    `INSERT INTO suppressions (email, reason, source)
     VALUES (?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       reason = excluded.reason,
       source = excluded.source`
  ).run(clean, reason, source);
}
