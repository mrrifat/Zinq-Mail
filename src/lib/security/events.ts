import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/**
 * Security log: sign-ins, password and 2FA changes, passkeys, app passwords,
 * org policy changes. Users see their own events; owners/admins see their
 * organisation's. Side table, created lazily.
 */

export type SecurityEventType =
  | "login.success"
  | "login.failed"
  | "login.new_device"
  | "login.blocked_ip"
  | "login.passkey"
  | "login.recovery_code_used"
  | "password.changed"
  | "password.change_required"
  | "2fa.enabled"
  | "2fa.disabled"
  | "2fa.reset_by_admin"
  | "2fa.recovery_regenerated"
  | "passkey.added"
  | "passkey.removed"
  | "app_password.created"
  | "app_password.revoked"
  | "session.revoked"
  | "session.revoked_by_admin"
  | "user.offboarded"
  | "org.require_2fa"
  | "org.ip_allowlist"
  | "org.password_policy"
  | "recovery_email.changed"
  | "account.deletion_scheduled"
  | "account.deletion_cancelled"
  | "delegation.granted"
  | "delegation.removed"
  | "support.action"
  | "org.deletion_scheduled"
  | "org.deletion_cancelled"
  | "pgp.enabled"
  | "pgp.disabled"
  | "pgp.key_exported"
  | "zk.enabled"
  | "zk.key_updated"
  | "zk.disabled"
  | "mail.legal_export";

export interface SecurityEvent {
  id: string;
  org_id: string;
  user_id: string | null;
  actor_email: string;
  type: SecurityEventType;
  ip: string;
  user_agent: string;
  detail: string;
  created_at: string;
}

const readyDbs = new WeakSet<object>();

export function ensureSecurityEventsTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS security_events (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT,
      actor_email TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  ).run();
  db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events (user_id, created_at)"
  ).run();
  db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_security_events_org ON security_events (org_id, created_at)"
  ).run();
  readyDbs.add(db);
}

export function logSecurityEvent(
  db: DatabaseSync,
  event: {
    orgId: string;
    userId?: string | null;
    actorEmail?: string;
    type: SecurityEventType;
    ip?: string;
    userAgent?: string;
    detail?: string;
  }
): void {
  try {
    ensureSecurityEventsTable(db);
    db.prepare(
      `INSERT INTO security_events (id, org_id, user_id, actor_email, type, ip, user_agent, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      event.orgId || "org-default",
      event.userId ?? null,
      (event.actorEmail || "").slice(0, 254),
      event.type,
      (event.ip || "").slice(0, 64),
      (event.userAgent || "").slice(0, 200),
      (event.detail || "").slice(0, 500)
    );
  } catch (err) {
    // The log must never break sign-in or settings changes.
    console.error("[security-events] could not record event", err);
  }
}

export function listUserSecurityEvents(db: DatabaseSync, userId: string, limit = 50): SecurityEvent[] {
  ensureSecurityEventsTable(db);
  return db
    .prepare(
      `SELECT id, org_id, user_id, actor_email, type, ip, user_agent, detail, created_at
       FROM security_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`
    )
    .all(userId, Math.min(Math.max(limit, 1), 200)) as unknown as SecurityEvent[];
}

export function listOrgSecurityEvents(db: DatabaseSync, orgId: string, limit = 100): SecurityEvent[] {
  ensureSecurityEventsTable(db);
  return db
    .prepare(
      `SELECT id, org_id, user_id, actor_email, type, ip, user_agent, detail, created_at
       FROM security_events WHERE org_id = ? ORDER BY created_at DESC LIMIT ?`
    )
    .all(orgId, Math.min(Math.max(limit, 1), 500)) as unknown as SecurityEvent[];
}

/** Shortcut for routes: logs an event for the signed-in user, with IP and browser from the request. */
export function logUserEvent(
  db: DatabaseSync,
  user: { id: string; email: string; org_id: string },
  type: SecurityEventType,
  reqHeaders?: Headers,
  detail = ""
): void {
  let ip = "";
  if (reqHeaders) {
    const fwd = reqHeaders.get("x-forwarded-for");
    const parts = fwd ? fwd.split(",").map((s) => s.trim()).filter(Boolean) : [];
    const trusted = Math.max(1, Number(process.env.TRUSTED_PROXY_COUNT || 1));
    ip = parts.length ? parts[Math.max(0, parts.length - trusted)] : reqHeaders.get("x-real-ip")?.trim() || "";
  }
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type,
    ip,
    userAgent: reqHeaders?.get("user-agent") || "",
    detail,
  });
}
