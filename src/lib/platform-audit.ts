import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { getDb } from "./db";
import { getClientIp } from "./rate-limit";
import type { PlatformActor } from "./superadmin-auth";

type Db = ReturnType<typeof getDb>;
const readyDbs = new WeakSet<object>();

/** Creates the platform audit table on this connection (SQLite or Postgres). */
export function ensurePlatformAuditTable(db: Db) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS platform_audit_log (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      staff_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT,
      detail TEXT,
      ip TEXT
    )`
  ).run();
  db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_platform_audit_created ON platform_audit_log(created_at)"
  ).run();
  readyDbs.add(db);
}

/**
 * Records one change made from the platform console. Every staff write goes
 * through here, whatever plan the affected organisation is on. A logging
 * failure never blocks the change itself.
 */
export function recordPlatformAudit(
  req: NextRequest,
  actor: PlatformActor,
  action: string,
  target: string | null,
  detail?: unknown
) {
  try {
    const db = getDb();
    ensurePlatformAuditTable(db);
    db.prepare(
      `INSERT INTO platform_audit_log (id, created_at, actor_id, actor_email, staff_role, action, target, detail, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      new Date().toISOString(),
      actor.user.id,
      actor.user.email.toLowerCase(),
      actor.staffRole,
      action,
      target,
      detail === undefined ? null : JSON.stringify(detail).slice(0, 4000),
      getClientIp(req.headers) || null
    );
  } catch (err) {
    console.error("[PlatformAudit] could not record", action, err);
  }
}

export interface PlatformAuditEntry {
  id: string;
  created_at: string;
  actor_email: string;
  staff_role: string;
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
}

export function listPlatformAudit(limit = 200): PlatformAuditEntry[] {
  const db = getDb();
  ensurePlatformAuditTable(db);
  const n = Math.max(1, Math.min(500, Math.floor(limit)));
  return db
    .prepare(
      `SELECT id, created_at, actor_email, staff_role, action, target, detail, ip
       FROM platform_audit_log ORDER BY created_at DESC LIMIT ?`
    )
    .all(n) as unknown as PlatformAuditEntry[];
}
