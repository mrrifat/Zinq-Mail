import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getClientIp } from "./rate-limit";

export interface AdminAuditInput {
  orgId: string;
  actorId?: string;
  actorEmail?: string;
  action: string;
  target?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
}

export function recordAdminAudit(
  db: DatabaseSync,
  input: AdminAuditInput
): void {
  try {
    db.prepare(
      `INSERT INTO audit_logs (id, org_id, actor_id, actor_email, action, target, metadata, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      input.orgId,
      input.actorId || "",
      input.actorEmail || "",
      input.action,
      input.target || "",
      JSON.stringify(input.metadata || {}),
      input.ip || ""
    );
  } catch (err) {
    console.warn("[Admin Audit] Failed to record audit event:", err);
  }
}

/** The same record for a signed-in admin's request, so routes only name what changed. */
export function auditAdminAction(
  db: DatabaseSync,
  actor: { id: string; email: string; org_id?: string | null },
  headers: Headers,
  action: string,
  target = "",
  metadata: Record<string, unknown> = {}
): void {
  recordAdminAudit(db, {
    orgId: actor.org_id || "org-default",
    actorId: actor.id,
    actorEmail: actor.email,
    action,
    target,
    metadata,
    ip: getClientIp(headers),
  });
}
