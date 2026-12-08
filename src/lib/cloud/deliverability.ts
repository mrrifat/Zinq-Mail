import type { DatabaseSync } from "node:sqlite";

export interface DeliverabilitySummary {
  totalSent: number;
  queuedPending: number;
  queuedDelivered: number;
  queuedFailed: number;
  suppressedCount: number;
}

export interface DeliverabilityDomainRow {
  id: string;
  domain: string;
  verified: number;
  spf_ok: number;
  dkim_ok: number;
  dmarc_ok: number;
  mx_ok: number;
}

export interface DeliverabilityQueueRow {
  id: string;
  from_email: string;
  recipient: string;
  subject: string;
  status: string;
  attempts: number;
  max_attempts: number;
  last_error: string;
  last_smtp_code: number;
  next_attempt_at: string;
  created_at: string;
}

export function getOrgDeliverabilityReport(
  db: DatabaseSync,
  orgId: string
): {
  summary: DeliverabilitySummary;
  domains: DeliverabilityDomainRow[];
  recentQueue: DeliverabilityQueueRow[];
} {
  const sentRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM messages m
       JOIN users u ON u.id = m.user_id
       WHERE u.org_id = ? AND m.folder = 'sent'`
    )
    .get(orgId) as { count: number } | undefined;

  const queueRows = db
    .prepare(
      `SELECT q.status, COUNT(*) AS count
       FROM outbound_queue q
       JOIN users u ON u.id = q.sender_user_id
       WHERE u.org_id = ?
       GROUP BY q.status`
    )
    .all(orgId) as Array<{ status: string; count: number }>;

  let queuedPending = 0;
  let queuedDelivered = 0;
  let queuedFailed = 0;
  for (const r of queueRows) {
    const c = Number(r.count ?? 0);
    if (r.status === "pending" || r.status === "processing") queuedPending += c;
    else if (r.status === "sent") queuedDelivered += c;
    else if (r.status === "failed" || r.status === "bounced") queuedFailed += c;
  }

  let suppressedCount = 0;
  try {
    const supRow = db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM suppression_list s
         JOIN domains d ON LOWER(d.domain) = LOWER(SUBSTR(s.email, INSTR(s.email, '@') + 1))
         WHERE d.org_id = ?`
      )
      .get(orgId) as { count: number } | undefined;
    suppressedCount = Number(supRow?.count ?? 0);
  } catch {
    suppressedCount = 0;
  }

  const domains = db
    .prepare(
      `SELECT id, domain, verified, spf_ok, dkim_ok, dmarc_ok, mx_ok
       FROM domains
       WHERE org_id = ?
       ORDER BY domain ASC`
    )
    .all(orgId) as unknown as DeliverabilityDomainRow[];

  const recentQueue = db
    .prepare(
      `SELECT q.id, q.from_email, q.recipient, q.subject, q.status,
              q.attempts, q.max_attempts, q.last_error, q.last_smtp_code,
              q.next_attempt_at, q.created_at
       FROM outbound_queue q
       JOIN users u ON u.id = q.sender_user_id
       WHERE u.org_id = ?
       ORDER BY q.created_at DESC
       LIMIT 25`
    )
    .all(orgId) as unknown as DeliverabilityQueueRow[];

  return {
    summary: {
      totalSent: Number(sentRow?.count ?? 0),
      queuedPending,
      queuedDelivered,
      queuedFailed,
      suppressedCount,
    },
    domains,
    recentQueue,
  };
}
