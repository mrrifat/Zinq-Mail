import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type SharedThreadStatus = "open" | "pending" | "resolved";

export interface SharedInboxMember {
  id: string;
  name: string;
  email: string;
}

export interface SharedThreadNote {
  id: string;
  author_user_id: string;
  author_name: string;
  body: string;
  created_at: string;
}

export interface SharedThreadCollab {
  aliasId: string;
  threadId: string;
  status: SharedThreadStatus;
  assigneeUserId: string;
  members: SharedInboxMember[];
  notes: SharedThreadNote[];
}

let tablesEnsured = false;

export function ensureSharedCollabTables(db: DatabaseSync): void {
  if (tablesEnsured) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS shared_thread_state (
      alias_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      assignee_user_id TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (alias_id, thread_id)
    );
    CREATE TABLE IF NOT EXISTS shared_thread_notes (
      id TEXT PRIMARY KEY,
      alias_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      author_user_id TEXT NOT NULL,
      author_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_shared_notes_thread
      ON shared_thread_notes(alias_id, thread_id, created_at);
  `);
  tablesEnsured = true;
}

export function isSharedInboxMember(
  db: DatabaseSync,
  aliasId: string,
  userId: string
): boolean {
  if (!aliasId || !userId) return false;
  const row = db
    .prepare(
      "SELECT 1 as ok FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?"
    )
    .get(aliasId, userId);
  return Boolean(row);
}

export function listSharedInboxMembers(
  db: DatabaseSync,
  aliasId: string
): SharedInboxMember[] {
  return db
    .prepare(
      `SELECT u.id, u.name, u.email
       FROM shared_inbox_members sim
       JOIN users u ON u.id = sim.user_id
       WHERE sim.alias_id = ?
       ORDER BY u.name ASC`
    )
    .all(aliasId) as unknown as SharedInboxMember[];
}

export function getSharedThreadCollab(
  db: DatabaseSync,
  aliasId: string,
  threadId: string
): SharedThreadCollab {
  ensureSharedCollabTables(db);
  const state = db
    .prepare(
      `SELECT status, assignee_user_id
       FROM shared_thread_state
       WHERE alias_id = ? AND thread_id = ?`
    )
    .get(aliasId, threadId) as
    | { status: string; assignee_user_id: string }
    | undefined;

  const status: SharedThreadStatus =
    state?.status === "pending" || state?.status === "resolved"
      ? state.status
      : "open";

  const notes = db
    .prepare(
      `SELECT id, author_user_id, author_name, body, created_at
       FROM shared_thread_notes
       WHERE alias_id = ? AND thread_id = ?
       ORDER BY created_at ASC`
    )
    .all(aliasId, threadId) as unknown as SharedThreadNote[];

  return {
    aliasId,
    threadId,
    status,
    assigneeUserId: state?.assignee_user_id || "",
    members: listSharedInboxMembers(db, aliasId),
    notes,
  };
}

export function updateSharedThreadState(
  db: DatabaseSync,
  params: {
    aliasId: string;
    threadId: string;
    actorUserId: string;
    status?: SharedThreadStatus;
    assigneeUserId?: string;
  }
): { ok: boolean; error?: string; collab?: SharedThreadCollab } {
  ensureSharedCollabTables(db);
  const current = getSharedThreadCollab(db, params.aliasId, params.threadId);
  const nextStatus = params.status ?? current.status;
  const nextAssignee =
    params.assigneeUserId !== undefined
      ? params.assigneeUserId
      : current.assigneeUserId;

  if (
    nextAssignee &&
    !isSharedInboxMember(db, params.aliasId, nextAssignee)
  ) {
    return { ok: false, error: "Assignee must be a member of this shared inbox" };
  }

  db.prepare(
    `INSERT INTO shared_thread_state (alias_id, thread_id, status, assignee_user_id, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (alias_id, thread_id) DO UPDATE SET
       status = EXCLUDED.status,
       assignee_user_id = EXCLUDED.assignee_user_id,
       updated_by = EXCLUDED.updated_by,
       updated_at = datetime('now')`
  ).run(
    params.aliasId,
    params.threadId,
    nextStatus,
    nextAssignee,
    params.actorUserId
  );

  return {
    ok: true,
    collab: getSharedThreadCollab(db, params.aliasId, params.threadId),
  };
}

export function addSharedThreadNote(
  db: DatabaseSync,
  params: {
    aliasId: string;
    threadId: string;
    authorUserId: string;
    authorName: string;
    body: string;
  }
): SharedThreadNote {
  ensureSharedCollabTables(db);
  const id = crypto.randomUUID();
  const trimmed = params.body.trim().slice(0, 2000);
  db.prepare(
    `INSERT INTO shared_thread_notes (id, alias_id, thread_id, author_user_id, author_name, body)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.aliasId,
    params.threadId,
    params.authorUserId,
    params.authorName,
    trimmed
  );
  return db
    .prepare(
      `SELECT id, author_user_id, author_name, body, created_at
       FROM shared_thread_notes WHERE id = ?`
    )
    .get(id) as unknown as SharedThreadNote;
}

export function deleteSharedThreadNote(
  db: DatabaseSync,
  params: { aliasId: string; noteId: string; actorUserId: string }
): boolean {
  ensureSharedCollabTables(db);
  const res = db
    .prepare(
      `DELETE FROM shared_thread_notes
       WHERE id = ? AND alias_id = ? AND author_user_id = ?`
    )
    .run(params.noteId, params.aliasId, params.actorUserId);
  return Number(res.changes || 0) > 0;
}
