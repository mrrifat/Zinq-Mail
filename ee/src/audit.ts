import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export interface AuditLogRow {
  id: string;
  org_id: string;
  actor_id: string;
  actor_email: string;
  action: string;
  target: string;
  metadata: string;
  ip: string;
  created_at: string;
}

export function recordAuditEvent(
  db: DatabaseSync,
  input: {
    orgId: string;
    actorId?: string;
    actorEmail?: string;
    action: string;
    target?: string;
    metadata?: Record<string, unknown>;
    ip?: string;
  }
): string {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO audit_logs (id, org_id, actor_id, actor_email, action, target, metadata, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.orgId,
    input.actorId || "",
    input.actorEmail || "",
    input.action,
    input.target || "",
    JSON.stringify(input.metadata || {}),
    (input.ip || "").slice(0, 64)
  );
  return id;
}

export function listAuditLogs(
  db: DatabaseSync,
  orgId: string,
  opts?: { limit?: number; action?: string }
): AuditLogRow[] {
  const limit = Math.min(500, Math.max(1, opts?.limit || 100));
  if (opts?.action) {
    return db
      .prepare(
        `SELECT * FROM audit_logs
         WHERE org_id = ? AND action = ?
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(orgId, opts.action, limit) as unknown as AuditLogRow[];
  }
  return db
    .prepare(
      `SELECT * FROM audit_logs
       WHERE org_id = ?
       ORDER BY created_at DESC LIMIT ?`
    )
    .all(orgId, limit) as unknown as AuditLogRow[];
}
