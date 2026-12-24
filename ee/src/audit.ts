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

/** Rows shown at a time. */
export const AUDIT_PAGE = 100;

export function countAuditLogs(db: DatabaseSync, orgId: string): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE org_id = ?").get(orgId) as { n: number | string };
  return Number(row.n);
}

/** Newest first. `offset` skips rows that are already shown. */
export function listAuditLogs(
  db: DatabaseSync,
  orgId: string,
  opts: { limit?: number; offset?: number; action?: string } = {}
): AuditLogRow[] {
  const limit = Math.min(1000, Math.max(1, opts.limit || AUDIT_PAGE));
  const params: Array<string | number> = [orgId];
  if (opts.action) params.push(opts.action);
  return db
    .prepare(
      `SELECT * FROM audit_logs
       WHERE org_id = ? ${opts.action ? "AND action = ?" : ""}
       ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, Math.max(0, opts.offset || 0)) as unknown as AuditLogRow[];
}
