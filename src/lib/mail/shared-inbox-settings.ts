import type { DatabaseSync } from "node:sqlite";
import { ensureSharedCollabTables, isSharedInboxMember } from "./shared-collab";

export type SharedInboxRole = "manager" | "member" | "readonly";

export interface SharedInboxSettings {
  autoReplyEnabled: boolean;
  autoReplySubject: string;
  autoReplyBody: string;
  signature: string;
  defaultAssigneeUserId: string;
}

export interface SharedInboxStats {
  memberCount: number;
  openCount: number;
  unassignedCount: number;
}

export const DEFAULT_SHARED_INBOX_SETTINGS: SharedInboxSettings = {
  autoReplyEnabled: false,
  autoReplySubject: "",
  autoReplyBody: "",
  signature: "",
  defaultAssigneeUserId: "",
};

const ensuredDbs = new WeakSet<object>();

export function ensureSharedInboxSettingsTables(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS shared_inbox_settings (
      alias_id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      auto_reply_enabled INTEGER NOT NULL DEFAULT 0,
      auto_reply_subject TEXT NOT NULL DEFAULT '',
      auto_reply_body TEXT NOT NULL DEFAULT '',
      signature TEXT NOT NULL DEFAULT '',
      default_assignee_user_id TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shared_inbox_member_roles (
      alias_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      PRIMARY KEY (alias_id, user_id)
    );
  `);
  ensuredDbs.add(db);
}

export function getSharedInboxSettings(
  db: DatabaseSync,
  aliasId: string
): SharedInboxSettings {
  ensureSharedInboxSettingsTables(db);
  const row = db
    .prepare(
      `SELECT auto_reply_enabled, auto_reply_subject, auto_reply_body, signature, default_assignee_user_id
       FROM shared_inbox_settings
       WHERE alias_id = ?`
    )
    .get(aliasId) as
    | {
        auto_reply_enabled: number;
        auto_reply_subject: string;
        auto_reply_body: string;
        signature: string;
        default_assignee_user_id: string;
      }
    | undefined;

  if (!row) return { ...DEFAULT_SHARED_INBOX_SETTINGS };
  return {
    autoReplyEnabled: Boolean(row.auto_reply_enabled),
    autoReplySubject: row.auto_reply_subject || "",
    autoReplyBody: row.auto_reply_body || "",
    signature: row.signature || "",
    defaultAssigneeUserId: row.default_assignee_user_id || "",
  };
}

export function upsertSharedInboxSettings(
  db: DatabaseSync,
  aliasId: string,
  orgId: string,
  settings: Partial<SharedInboxSettings>
): SharedInboxSettings {
  ensureSharedInboxSettingsTables(db);
  const current = getSharedInboxSettings(db, aliasId);
  const next: SharedInboxSettings = {
    autoReplyEnabled:
      settings.autoReplyEnabled !== undefined
        ? Boolean(settings.autoReplyEnabled)
        : current.autoReplyEnabled,
    autoReplySubject:
      settings.autoReplySubject !== undefined
        ? settings.autoReplySubject.trim()
        : current.autoReplySubject,
    autoReplyBody:
      settings.autoReplyBody !== undefined
        ? settings.autoReplyBody.trim()
        : current.autoReplyBody,
    signature:
      settings.signature !== undefined
        ? settings.signature.trim()
        : current.signature,
    defaultAssigneeUserId:
      settings.defaultAssigneeUserId !== undefined
        ? settings.defaultAssigneeUserId.trim()
        : current.defaultAssigneeUserId,
  };

  db.prepare(
    `INSERT INTO shared_inbox_settings (
       alias_id, org_id, auto_reply_enabled, auto_reply_subject, auto_reply_body,
       signature, default_assignee_user_id, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (alias_id) DO UPDATE SET
       org_id = EXCLUDED.org_id,
       auto_reply_enabled = EXCLUDED.auto_reply_enabled,
       auto_reply_subject = EXCLUDED.auto_reply_subject,
       auto_reply_body = EXCLUDED.auto_reply_body,
       signature = EXCLUDED.signature,
       default_assignee_user_id = EXCLUDED.default_assignee_user_id,
       updated_at = datetime('now')`
  ).run(
    aliasId,
    orgId,
    next.autoReplyEnabled ? 1 : 0,
    next.autoReplySubject,
    next.autoReplyBody,
    next.signature,
    next.defaultAssigneeUserId
  );

  return next;
}

export function getSharedInboxMemberRoles(
  db: DatabaseSync,
  aliasId: string
): Record<string, SharedInboxRole> {
  ensureSharedInboxSettingsTables(db);
  const rows = db
    .prepare(
      "SELECT user_id, role FROM shared_inbox_member_roles WHERE alias_id = ?"
    )
    .all(aliasId) as Array<{ user_id: string; role: string }>;

  const roles: Record<string, SharedInboxRole> = {};
  for (const row of rows) {
    if (row.role === "manager" || row.role === "readonly" || row.role === "member") {
      roles[row.user_id] = row.role;
    }
  }
  return roles;
}

export function getSharedInboxMemberRole(
  db: DatabaseSync,
  aliasId: string,
  userId: string
): SharedInboxRole {
  ensureSharedInboxSettingsTables(db);
  const row = db
    .prepare(
      "SELECT role FROM shared_inbox_member_roles WHERE alias_id = ? AND user_id = ?"
    )
    .get(aliasId, userId) as { role: string } | undefined;

  if (row?.role === "manager" || row?.role === "readonly") {
    return row.role;
  }
  return "member";
}

export function setSharedInboxMemberRoles(
  db: DatabaseSync,
  aliasId: string,
  rolesByUserId: Record<string, SharedInboxRole>
): void {
  ensureSharedInboxSettingsTables(db);
  db.prepare("DELETE FROM shared_inbox_member_roles WHERE alias_id = ?").run(
    aliasId
  );
  const stmt = db.prepare(
    `INSERT INTO shared_inbox_member_roles (alias_id, user_id, role)
     VALUES (?, ?, ?)
     ON CONFLICT (alias_id, user_id) DO UPDATE SET role = EXCLUDED.role`
  );
  for (const [userId, role] of Object.entries(rolesByUserId)) {
    if (!userId) continue;
    stmt.run(aliasId, userId, role);
  }
}

export function getSharedInboxStatsByOrg(
  db: DatabaseSync,
  orgId: string
): Record<string, SharedInboxStats> {
  ensureSharedInboxSettingsTables(db);
  ensureSharedCollabTables(db);

  const memberRows = db
    .prepare(
      `SELECT a.id as alias_id, COUNT(sim.user_id) as member_count
       FROM aliases a
       LEFT JOIN shared_inbox_members sim ON sim.alias_id = a.id
       WHERE a.org_id = ? AND a.type = 'shared'
       GROUP BY a.id`
    )
    .all(orgId) as Array<{ alias_id: string; member_count: number }>;

  const stats: Record<string, SharedInboxStats> = {};
  for (const r of memberRows) {
    stats[r.alias_id] = {
      memberCount: Number(r.member_count || 0),
      openCount: 0,
      unassignedCount: 0,
    };
  }

  // Count distinct threads in active folders (not trash/spam) per shared inbox,
  // treating threads without a shared_thread_state row as 'open' and unassigned.
  const threadRows = db
    .prepare(
      `SELECT m.shared_alias_id as alias_id,
              m.thread_id as thread_id,
              COALESCE(sts.status, 'open') as status,
              COALESCE(sts.assignee_user_id, '') as assignee_user_id
       FROM messages m
       JOIN aliases a ON a.id = m.shared_alias_id
       LEFT JOIN shared_thread_state sts
         ON sts.alias_id = m.shared_alias_id AND sts.thread_id = m.thread_id
       WHERE a.org_id = ?
         AND a.type = 'shared'
         AND m.shared_alias_id != ''
         AND m.folder NOT IN ('trash', 'spam')
       GROUP BY m.shared_alias_id, m.thread_id, sts.status, sts.assignee_user_id`
    )
    .all(orgId) as Array<{
    alias_id: string;
    thread_id: string;
    status: string;
    assignee_user_id: string;
  }>;

  for (const row of threadRows) {
    const entry = stats[row.alias_id] ?? {
      memberCount: 0,
      openCount: 0,
      unassignedCount: 0,
    };
    if (row.status !== "resolved") {
      entry.openCount += 1;
      if (!row.assignee_user_id) {
        entry.unassignedCount += 1;
      }
    }
    stats[row.alias_id] = entry;
  }

  return stats;
}

export function applySharedInboxDefaultsOnInbound(
  db: DatabaseSync,
  aliasId: string,
  threadId: string
): void {
  if (!aliasId || !threadId) return;
  const settings = getSharedInboxSettings(db, aliasId);
  if (!settings.defaultAssigneeUserId) return;
  if (!isSharedInboxMember(db, aliasId, settings.defaultAssigneeUserId)) return;

  ensureSharedCollabTables(db);
  db.prepare(
    `INSERT INTO shared_thread_state (
       alias_id, thread_id, status, assignee_user_id, updated_by, updated_at
     )
     VALUES (?, ?, 'open', ?, '', datetime('now'))
     ON CONFLICT (alias_id, thread_id) DO NOTHING`
  ).run(aliasId, threadId, settings.defaultAssigneeUserId);
}
