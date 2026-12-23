/**
 * Usage report for organisation admins: how much each mailbox sends and
 * receives, and how full it is. Counts only, never subjects or addresses.
 * Counted from the mail still in each mailbox, so emptied trash and spam
 * are not in it.
 */
import type { DatabaseSync } from "node:sqlite";
import { csvCell } from "./mailbox-csv";

export const USAGE_PERIODS = [7, 30, 90] as const;
/** A mailbox this full is listed as running out of space. */
export const NEARLY_FULL_PCT = 80;

export interface UsageRow {
  id: string;
  email: string;
  name: string;
  status: string;
  sent: number;
  received: number;
  usedBytes: number;
  quotaBytes: number;
  /** 0 when the mailbox has no limit of its own. */
  usedPct: number;
}

export interface UsageReport {
  days: number;
  totals: { sent: number; received: number; usedBytes: number; nearlyFull: number };
  rows: UsageRow[];
}

export function getUsageReport(db: DatabaseSync, orgId: string, days: number, now = new Date()): UsageReport {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const people = db
    .prepare("SELECT id, email, name, status, storage_used_bytes, storage_quota_bytes FROM users WHERE org_id = ? ORDER BY email")
    .all(orgId) as unknown as Array<{
    id: string;
    email: string;
    name: string;
    status: string;
    storage_used_bytes: number | string;
    storage_quota_bytes: number | string;
  }>;
  // Shared inbox mail is stored under one member, so it would count against that person.
  const counts = db
    .prepare(
      `SELECT m.user_id,
              SUM(CASE WHEN m.folder = 'sent' OR (m.folder = 'trash' AND lower(m.from_email) = lower(u.email)) THEN 1 ELSE 0 END) AS sent,
              SUM(CASE WHEN m.folder NOT IN ('sent', 'drafts', 'spam') AND lower(m.from_email) <> lower(u.email) THEN 1 ELSE 0 END) AS received
       FROM messages m
       JOIN users u ON u.id = m.user_id
       WHERE u.org_id = ? AND m.created_at >= ? AND COALESCE(m.shared_alias_id, '') = ''
       GROUP BY m.user_id`
    )
    .all(orgId, since) as unknown as Array<{ user_id: string; sent: number | string; received: number | string }>;
  const byUser = new Map(counts.map((c) => [c.user_id, c]));

  const rows = people.map((p): UsageRow => {
    const usedBytes = Number(p.storage_used_bytes) || 0;
    const quotaBytes = Number(p.storage_quota_bytes) || 0;
    return {
      id: p.id,
      email: p.email,
      name: p.name,
      status: p.status,
      sent: Number(byUser.get(p.id)?.sent) || 0,
      received: Number(byUser.get(p.id)?.received) || 0,
      usedBytes,
      quotaBytes,
      usedPct: quotaBytes > 0 ? Math.round((usedBytes / quotaBytes) * 100) : 0,
    };
  });
  const sum = (pick: (r: UsageRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  return {
    days,
    totals: {
      sent: sum((r) => r.sent),
      received: sum((r) => r.received),
      usedBytes: sum((r) => r.usedBytes),
      nearlyFull: rows.filter((r) => r.usedPct >= NEARLY_FULL_PCT).length,
    },
    rows,
  };
}

export function usageToCsv(report: UsageReport): string {
  const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);
  const header = ["Email", "Name", `Sent (last ${report.days} days)`, `Received (last ${report.days} days)`, "Storage used (MB)", "Storage limit (MB)", "Storage used (%)"];
  const lines = report.rows.map((r) =>
    [r.email, r.name, r.sent, r.received, mb(r.usedBytes), r.quotaBytes ? mb(r.quotaBytes) : "", r.quotaBytes ? r.usedPct : ""].map(csvCell).join(",")
  );
  // Byte order mark so Excel reads names with accents correctly.
  return "\uFEFF" + [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
}
