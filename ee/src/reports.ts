import type { DatabaseSync } from "node:sqlite";

export interface AdminReport {
  totalMailboxes: number;
  activeMailboxes: number;
  suspendedMailboxes: number;
  totpAdoptedCount: number;
  totpAdoptionPct: number;
  totalStorageUsedBytes: number;
  totalMessages: number;
  outboundLast7Days: number;
  topMailboxesByStorage: Array<{
    email: string;
    name: string;
    storage_used_bytes: number;
  }>;
}

export function getAdminReport(db: DatabaseSync, orgId: string): AdminReport {
  const userAgg = db
    .prepare(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended,
        SUM(CASE WHEN totp_enabled = 1 THEN 1 ELSE 0 END) as totp_count,
        COALESCE(SUM(storage_used_bytes), 0) as used_bytes
       FROM users WHERE org_id = ?`
    )
    .get(orgId) as {
    total: number;
    active: number | null;
    suspended: number | null;
    totp_count: number | null;
    used_bytes: number;
  };

  const msgAgg = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM messages m
       JOIN users u ON u.id = m.user_id
       WHERE u.org_id = ?`
    )
    .get(orgId) as { c: number };

  const since7d = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  const outAgg = db
    .prepare(
      `SELECT COALESCE(SUM(osl.count), 0) as c
       FROM outbound_send_log osl
       JOIN users u ON u.id = osl.user_id
       WHERE u.org_id = ? AND osl.sent_date >= ?`
    )
    .get(orgId, since7d) as { c: number };

  const topMailboxes = db
    .prepare(
      `SELECT email, name, storage_used_bytes
       FROM users WHERE org_id = ?
       ORDER BY storage_used_bytes DESC LIMIT 5`
    )
    .all(orgId) as Array<{
    email: string;
    name: string;
    storage_used_bytes: number;
  }>;

  const total = userAgg.total || 0;
  const totpAdoptedCount = userAgg.totp_count || 0;

  return {
    totalMailboxes: total,
    activeMailboxes: userAgg.active || 0,
    suspendedMailboxes: userAgg.suspended || 0,
    totpAdoptedCount,
    totpAdoptionPct: total > 0 ? Math.round((totpAdoptedCount / total) * 100) : 0,
    totalStorageUsedBytes: userAgg.used_bytes || 0,
    totalMessages: msgAgg.c || 0,
    outboundLast7Days: outAgg.c || 0,
    topMailboxesByStorage: topMailboxes,
  };
}
