import crypto from "node:crypto";
import { getDb } from "../db";

export interface AbuseCaseRow {
  id: string;
  org_id: string;
  user_id: string;
  email: string;
  reason: string;
  severity: "low" | "medium" | "high" | "critical";
  evidence_json: string;
  status: "open" | "investigating" | "resolved" | "suspended";
  resolved_by: string;
  resolved_at: string;
  created_at: string;
  updated_at: string;
}

export function openAbuseCaseIfNew(input: {
  orgId?: string;
  userId?: string;
  email?: string;
  reason: string;
  severity: "low" | "medium" | "high" | "critical";
  evidence?: Record<string, unknown>;
}): { id: string; created: boolean } {
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id FROM abuse_cases
       WHERE email = ? AND reason = ? AND status IN ('open', 'investigating')
       LIMIT 1`
    )
    .get((input.email || "").toLowerCase(), input.reason) as
    | { id: string }
    | undefined;

  if (existing) return { id: existing.id, created: false };

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO abuse_cases (
      id, org_id, user_id, email, reason, severity, evidence_json, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
  ).run(
    id,
    input.orgId || "",
    input.userId || "",
    (input.email || "").toLowerCase(),
    input.reason,
    input.severity,
    JSON.stringify(input.evidence || {}),
    now,
    now
  );

  return { id, created: true };
}

/**
 * Scans outbound_queue failures and outbound_send_log spikes for abuse signals.
 */
export function scanForAbuseSignals(): { opened: number } {
  const db = getDb();
  let opened = 0;

  // 1. High permanent bounce rate (>= 5 failed deliveries per sender)
  const bounceSpikes = db
    .prepare(
      `SELECT oq.sender_user_id, u.email, u.org_id, COUNT(*) as fail_count
       FROM outbound_queue oq
       JOIN users u ON u.id = oq.sender_user_id
       WHERE oq.status = 'failed'
       GROUP BY oq.sender_user_id, u.email, u.org_id
       HAVING COUNT(*) >= 5`
    )
    .all() as Array<{
    sender_user_id: string;
    email: string;
    org_id: string;
    fail_count: number;
  }>;

  for (const row of bounceSpikes) {
    const res = openAbuseCaseIfNew({
      orgId: row.org_id,
      userId: row.sender_user_id,
      email: row.email,
      reason: "High outbound bounce rate",
      severity: row.fail_count >= 20 ? "critical" : "high",
      evidence: { failedDeliveries: row.fail_count },
    });
    if (res.created) opened++;
  }

  // 2. Sudden daily send volume spike on Free/Solo plans (>= 40 sends today)
  const today = new Date().toISOString().slice(0, 10);
  const sendSpikes = db
    .prepare(
      `SELECT osl.user_id, u.email, u.org_id, o.plan_id, osl.count
       FROM outbound_send_log osl
       JOIN users u ON u.id = osl.user_id
       LEFT JOIN organisations o ON o.id = u.org_id
       WHERE osl.sent_date = ? AND osl.count >= 40 AND COALESCE(o.plan_id, 'free') IN ('free', 'solo')`
    )
    .all(today) as Array<{
    user_id: string;
    email: string;
    org_id: string;
    plan_id: string;
    count: number;
  }>;

  for (const row of sendSpikes) {
    const res = openAbuseCaseIfNew({
      orgId: row.org_id,
      userId: row.user_id,
      email: row.email,
      reason: "Abnormal daily send spike on Free/Solo tier",
      severity: "medium",
      evidence: { sentToday: row.count, planId: row.plan_id, date: today },
    });
    if (res.created) opened++;
  }

  return { opened };
}

export function resolveAbuseCase(
  caseId: string,
  action: "investigating" | "resolve" | "suspend" | "unsuspend",
  actorEmail: string
): AbuseCaseRow | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM abuse_cases WHERE id = ?")
    .get(caseId) as AbuseCaseRow | undefined;

  if (!row) return null;
  const now = new Date().toISOString();

  let nextStatus: AbuseCaseRow["status"] = "investigating";
  if (action === "resolve" || action === "unsuspend") nextStatus = "resolved";
  if (action === "suspend") nextStatus = "suspended";

  if (action === "suspend" && row.user_id) {
    db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(
      row.user_id
    );
  } else if (action === "unsuspend" && row.user_id) {
    db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(
      row.user_id
    );
  }

  db.prepare(
    `UPDATE abuse_cases
     SET status = ?, resolved_by = ?, resolved_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextStatus,
    nextStatus === "resolved" || nextStatus === "suspended" ? actorEmail : "",
    nextStatus === "resolved" || nextStatus === "suspended" ? now : "",
    now,
    caseId
  );

  return db
    .prepare("SELECT * FROM abuse_cases WHERE id = ?")
    .get(caseId) as AbuseCaseRow;
}
