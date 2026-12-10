/**
 * Superadmin "Users" tab: find a person by address, name or id and see the
 * facts support needs. Read-only; actions live in the actions route.
 */
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";
import { getPersonalPlan } from "../free/personal";
import { getUserPreferences } from "../settings/preferences";
import { ensureSecurityEventsTable } from "../security/events";
import { ensureInviteTables } from "../admin/invites";
import { getScheduledDeletion } from "../account/deletion";

export interface UserHit {
  id: string;
  email: string;
  name: string;
  org_id: string;
  org_name: string;
  role: string;
  status: string;
  kind: "user" | "invite";
}

export function searchUsers(db: DatabaseSync, q: string, limit = 25): UserHit[] {
  const term = q.trim().toLowerCase();
  if (term.length < 2) return [];
  const like = `%${term.replace(/[%_]/g, "")}%`;
  const users = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.org_id, COALESCE(o.name, '') AS org_name, u.role, COALESCE(u.status, 'active') AS status
       FROM users u LEFT JOIN organisations o ON o.id = u.org_id
       WHERE u.id = ? OR LOWER(u.email) LIKE ? OR LOWER(u.name) LIKE ?
       ORDER BY u.email LIMIT ?`
    )
    .all(term, like, like, limit) as Array<Omit<UserHit, "kind">>;
  ensureInviteTables(db);
  const invites = db
    .prepare(
      `SELECT i.id, i.email, i.name, i.org_id, COALESCE(o.name, '') AS org_name, i.role, 'invited' AS status
       FROM org_invites i LEFT JOIN organisations o ON o.id = i.org_id
       WHERE i.accepted_at IS NULL AND i.revoked_at IS NULL
         AND (LOWER(i.email) LIKE ? OR LOWER(i.personal_email) LIKE ?)
       ORDER BY i.created_at DESC LIMIT ?`
    )
    .all(like, like, 10) as Array<Omit<UserHit, "kind">>;
  return [
    ...users.map((u) => ({ ...u, kind: "user" as const })),
    ...invites.map((i) => ({ ...i, kind: "invite" as const })),
  ];
}

export interface UserDetail {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  created_at: string;
  org: { id: string; name: string; plan_id: string; status: string; billing_status: string | null };
  plan: string;
  lastSignIn: string | null;
  activeSessions: number;
  has2fa: boolean;
  passkeys: number;
  hasRecoveryEmail: boolean;
  storageUsedBytes: number;
  quotaBytes: number;
  deletionScheduledFor: string | null;
  events: Array<{ type: string; ip: string; detail: string; created_at: string; actor_email: string }>;
  pendingInvites: Array<{ id: string; email: string; personal_email: string; expires_at: string }>;
}

export function getUserDetail(db: DatabaseSync, userId: string): UserDetail | null {
  const u = db
    .prepare(
      `SELECT id, email, name, role, COALESCE(status, 'active') AS status, created_at, org_id,
              COALESCE(totp_enabled, 0) AS totp_enabled, COALESCE(storage_used_bytes, 0) AS storage_used_bytes,
              COALESCE(storage_quota_bytes, 0) AS quota_bytes
       FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: string;
        email: string;
        name: string;
        role: string;
        status: string;
        created_at: string;
        org_id: string;
        totp_enabled: number;
        storage_used_bytes: number;
        quota_bytes: number;
      }
    | undefined;
  if (!u) return null;
  const org = (db
    .prepare("SELECT id, name, plan_id, COALESCE(status, 'active') AS status, billing_status FROM organisations WHERE id = ?")
    .get(u.org_id) as UserDetail["org"] | undefined) || {
    id: u.org_id,
    name: "",
    plan_id: "",
    status: "",
    billing_status: null,
  };

  let plan = org.plan_id || "";
  if (u.org_id === FREE_ORG_ID) {
    const p = getPersonalPlan(db, u.id);
    plan = p?.status === "active" ? "personal" : "free";
  }

  const last = db.prepare("SELECT MAX(created_at) AS at FROM sessions WHERE user_id = ?").get(u.id) as { at: string | null } | undefined;
  const active = db
    .prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL")
    .get(u.id) as { n: number | string } | undefined;
  let passkeys = 0;
  try {
    const r = db.prepare("SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?").get(u.id) as { n: number | string } | undefined;
    passkeys = Number(r?.n || 0);
  } catch {
    /* passkeys table not created yet */
  }
  const recovery = (getUserPreferences(db, u.id).recoveryEmail || "").trim();

  ensureSecurityEventsTable(db);
  const events = db
    .prepare(
      `SELECT type, ip, detail, created_at, actor_email FROM security_events
       WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`
    )
    .all(u.id) as UserDetail["events"];

  ensureInviteTables(db);
  const pendingInvites = db
    .prepare(
      `SELECT id, email, personal_email, expires_at FROM org_invites
       WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL
       ORDER BY created_at DESC LIMIT 20`
    )
    .all(u.org_id) as UserDetail["pendingInvites"];

  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    status: u.status,
    created_at: u.created_at,
    org,
    plan,
    lastSignIn: last?.at || null,
    activeSessions: Number(active?.n || 0),
    has2fa: Number(u.totp_enabled) === 1,
    passkeys,
    hasRecoveryEmail: Boolean(recovery),
    storageUsedBytes: Number(u.storage_used_bytes || 0),
    quotaBytes: Number(u.quota_bytes || 0),
    deletionScheduledFor: getScheduledDeletion(db, u.id)?.purge_after || null,
    events,
    pendingInvites: u.org_id === FREE_ORG_ID ? [] : pendingInvites,
  };
}
