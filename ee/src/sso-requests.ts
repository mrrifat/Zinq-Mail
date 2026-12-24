import type { DatabaseSync } from "node:sqlite";

/**
 * Sign-ins that are under way. They are kept in the database, so every server
 * process can check the answer, and each can be used once.
 */

/** How long someone has to finish signing in at their company's login page. */
export const SSO_REQUEST_TTL_MS = 10 * 60 * 1000;

export function saveSsoRequest(db: DatabaseSync, orgId: string, id: string, value: string, ttlMs = SSO_REQUEST_TTL_MS) {
  const now = Math.floor(Date.now() / 1000);
  db.prepare("DELETE FROM sso_requests WHERE expires_at < ?").run(now);
  db.prepare("INSERT INTO sso_requests (id, org_id, value, expires_at) VALUES (?, ?, ?, ?)").run(id, orgId, value, now + ttlMs / 1000);
}

/** Takes a request out of the database, so the same answer sent twice can't pass twice. */
export function takeSsoRequest(db: DatabaseSync, orgId: string, id: string): string | null {
  const row = db
    .prepare("SELECT value FROM sso_requests WHERE id = ? AND org_id = ? AND expires_at >= ?")
    .get(id, orgId, Math.floor(Date.now() / 1000)) as { value: string } | undefined;
  if (!row) return null;
  const removed = db.prepare("DELETE FROM sso_requests WHERE id = ? AND org_id = ?").run(id, orgId);
  return Number(removed.changes) > 0 ? row.value : null;
}
