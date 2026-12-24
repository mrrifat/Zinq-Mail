import type { DatabaseSync } from "node:sqlite";
import { ensurePasskeysTable, NO_SECOND_FACTOR_SQL } from "../../src/lib/security/passkeys";

export interface AdminReport {
  totalMailboxes: number;
  activeMailboxes: number;
  suspendedMailboxes: number;
  /** Active mailboxes with an authenticator app or a passkey. */
  with2faCount: number;
  with2faPct: number;
  totalStorageUsedBytes: number;
  totalMessages: number;
  outboundLast7Days: number;
  /** Every mailbox: who has no 2FA yet and how full it is, fullest first. */
  mailboxes: Array<{
    email: string;
    name: string;
    status: string;
    has2fa: boolean;
    usedBytes: number;
    /** 0 when the mailbox has no limit of its own. */
    quotaBytes: number;
  }>;
}

export function getAdminReport(db: DatabaseSync, orgId: string): AdminReport {
  ensurePasskeysTable(db);
  const userAgg = db
    .prepare(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended,
        COALESCE(SUM(storage_used_bytes), 0) as used_bytes
       FROM users WHERE org_id = ?`
    )
    .get(orgId) as {
    total: number;
    active: number | null;
    suspended: number | null;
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

  const mailboxes = db
    .prepare(
      `SELECT u.email, u.name, u.status, u.storage_used_bytes, u.storage_quota_bytes,
              CASE WHEN ${NO_SECOND_FACTOR_SQL} THEN 0 ELSE 1 END AS has_2fa
       FROM users u WHERE u.org_id = ?
       ORDER BY u.storage_used_bytes DESC, u.email`
    )
    .all(orgId) as Array<{
    email: string;
    name: string;
    status: string;
    has_2fa: number | string;
    storage_used_bytes: number | string;
    storage_quota_bytes: number | string;
  }>;

  const total = Number(userAgg.total) || 0;
  const active = mailboxes.filter((m) => m.status === "active");
  const with2faCount = active.filter((m) => Number(m.has_2fa) === 1).length;

  return {
    totalMailboxes: total,
    activeMailboxes: userAgg.active || 0,
    suspendedMailboxes: userAgg.suspended || 0,
    with2faCount,
    // Rounded down: 100% only when it is everyone.
    with2faPct: active.length > 0 ? Math.floor((with2faCount / active.length) * 100) : 0,
    totalStorageUsedBytes: userAgg.used_bytes || 0,
    totalMessages: msgAgg.c || 0,
    outboundLast7Days: outAgg.c || 0,
    mailboxes: mailboxes.map((m) => ({
      email: m.email,
      name: m.name,
      status: m.status,
      has2fa: Number(m.has_2fa) === 1,
      usedBytes: Number(m.storage_used_bytes) || 0,
      quotaBytes: Number(m.storage_quota_bytes) || 0,
    })),
  };
}
