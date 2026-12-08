import type { DatabaseSync } from "node:sqlite";

export interface SharedThreadViewer {
  userId: string;
  userName: string;
  activity: "viewing" | "replying";
  updatedAtMs: number;
}

const PRESENCE_TTL_MS = 45_000;
const ensuredDbs = new WeakSet<object>();

export function ensureSharedPresenceTable(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS shared_thread_presence (
      alias_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      activity TEXT NOT NULL DEFAULT 'viewing',
      updated_at_ms BIGINT NOT NULL DEFAULT 0,
      PRIMARY KEY (alias_id, thread_id, user_id)
    );
  `);
  ensuredDbs.add(db);
}

export function touchSharedThreadPresence(
  db: DatabaseSync,
  params: {
    aliasId: string;
    threadId: string;
    userId: string;
    userName: string;
    activity?: "viewing" | "replying";
  }
): SharedThreadViewer[] {
  ensureSharedPresenceTable(db);
  const now = Date.now();
  const activity = params.activity === "replying" ? "replying" : "viewing";

  db.prepare(
    `INSERT INTO shared_thread_presence (
       alias_id, thread_id, user_id, user_name, activity, updated_at_ms
     )
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (alias_id, thread_id, user_id) DO UPDATE SET
       user_name = EXCLUDED.user_name,
       activity = EXCLUDED.activity,
       updated_at_ms = EXCLUDED.updated_at_ms`
  ).run(
    params.aliasId,
    params.threadId,
    params.userId,
    params.userName,
    activity,
    now
  );

  return listSharedThreadViewers(db, {
    aliasId: params.aliasId,
    threadId: params.threadId,
    excludeUserId: params.userId,
  });
}

export function listSharedThreadViewers(
  db: DatabaseSync,
  params: { aliasId: string; threadId: string; excludeUserId?: string }
): SharedThreadViewer[] {
  ensureSharedPresenceTable(db);
  const cutoff = Date.now() - PRESENCE_TTL_MS;
  const rows = db
    .prepare(
      `SELECT user_id, user_name, activity, updated_at_ms
       FROM shared_thread_presence
       WHERE alias_id = ? AND thread_id = ? AND updated_at_ms >= ? AND user_id != ?
       ORDER BY updated_at_ms DESC`
    )
    .all(
      params.aliasId,
      params.threadId,
      cutoff,
      params.excludeUserId || ""
    ) as Array<{
    user_id: string;
    user_name: string;
    activity: string;
    updated_at_ms: number;
  }>;

  return rows.map((r) => ({
    userId: r.user_id,
    userName: r.user_name || "Teammate",
    activity: r.activity === "replying" ? "replying" : "viewing",
    updatedAtMs: Number(r.updated_at_ms || 0),
  }));
}
