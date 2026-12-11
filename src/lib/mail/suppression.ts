import type { DatabaseSync } from "node:sqlite";

/**
 * Do-not-send list.
 *
 * Entries are kept per sending domain, the way Mailgun and other senders do
 * it: a spam complaint about one company's mail must not stop another
 * company from writing to that person. Only hard bounces (the address does
 * not exist) and spam complaints are added; a full mailbox, a temporary
 * failure or a block by the receiving server's spam filter never are.
 *
 * The older global `suppressions` table is still honoured for hard bounces.
 */

export type SuppressionReason = "bounce" | "complaint";

export interface SuppressionEntry {
  email: string;
  senderDomain: string;
  reason: SuppressionReason;
  detail: string;
  createdAt: string;
}

const ready = new WeakSet<DatabaseSync>();
function ensureTable(db: DatabaseSync) {
  if (ready.has(db)) return;
  db.exec(
    `CREATE TABLE IF NOT EXISTS domain_suppressions (
      email TEXT NOT NULL,
      sender_domain TEXT NOT NULL,
      reason TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'mailgun',
      created_at TEXT NOT NULL,
      PRIMARY KEY (email, sender_domain)
    )`
  );
  ready.add(db);
}

function clean(s: string): string {
  return (s || "").trim().toLowerCase();
}

export function isEmailSuppressed(
  db: DatabaseSync,
  email: string,
  senderDomain = ""
): boolean {
  const addr = clean(email);
  if (!addr) return false;
  ensureTable(db);
  const dom = clean(senderDomain);
  if (dom) {
    const row = db
      .prepare("SELECT 1 FROM domain_suppressions WHERE email = ? AND sender_domain = ?")
      .get(addr, dom);
    if (row) return true;
  }
  const legacy = db
    .prepare("SELECT reason FROM suppressions WHERE email = ?")
    .get(addr) as { reason?: string } | undefined;
  // Old global rows: only a hard bounce is a fact about the address itself.
  return Boolean(legacy && legacy.reason !== "complained");
}

export function addSuppression(
  db: DatabaseSync,
  email: string,
  reason: SuppressionReason,
  senderDomain: string,
  detail = "",
  source = "mailgun"
) {
  const addr = clean(email);
  const dom = clean(senderDomain);
  if (!addr || !dom) return;
  ensureTable(db);
  db.prepare(
    `INSERT INTO domain_suppressions (email, sender_domain, reason, detail, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(email, sender_domain) DO UPDATE SET
       reason = excluded.reason,
       detail = excluded.detail,
       source = excluded.source`
  ).run(addr, dom, reason, detail.slice(0, 300), source, new Date().toISOString());
}

/** Entries for the given sending domains (an org's own domains). */
export function listSuppressions(
  db: DatabaseSync,
  senderDomains: string[],
  limit = 200
): SuppressionEntry[] {
  const doms = senderDomains.map(clean).filter(Boolean);
  if (!doms.length) return [];
  ensureTable(db);
  const marks = doms.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT email, sender_domain, reason, detail, created_at FROM domain_suppressions
       WHERE sender_domain IN (${marks})
       ORDER BY created_at DESC LIMIT ?`
    )
    .all(...doms, limit) as Array<{
    email: string;
    sender_domain: string;
    reason: string;
    detail: string;
    created_at: string;
  }>;
  return rows.map((r) => ({
    email: r.email,
    senderDomain: r.sender_domain,
    reason: r.reason === "complaint" ? "complaint" : "bounce",
    detail: r.detail,
    createdAt: r.created_at,
  }));
}

/** Remove an address for the given sending domains. Returns rows removed. */
export function removeSuppression(
  db: DatabaseSync,
  email: string,
  senderDomains: string[]
): number {
  const addr = clean(email);
  const doms = senderDomains.map(clean).filter(Boolean);
  if (!addr || !doms.length) return 0;
  ensureTable(db);
  const marks = doms.map(() => "?").join(", ");
  const res = db
    .prepare(`DELETE FROM domain_suppressions WHERE email = ? AND sender_domain IN (${marks})`)
    .run(addr, ...doms);
  // A legacy global hard-bounce row would keep blocking; lifting it only
  // allows sending again, so it is safe to clear.
  const legacy = db.prepare("DELETE FROM suppressions WHERE email = ?").run(addr);
  return Number(res.changes || 0) + Number(legacy.changes || 0);
}
