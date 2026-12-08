import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export interface SharedInboxTemplate {
  id: string;
  alias_id: string;
  title: string;
  body: string;
  created_by: string;
  created_at: string;
}

const ensuredDbs = new WeakSet<object>();

export function ensureSharedTemplatesTable(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS shared_inbox_templates (
      id TEXT PRIMARY KEY,
      alias_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_shared_templates_alias
      ON shared_inbox_templates(alias_id, created_at DESC);
  `);
  ensuredDbs.add(db);
}

export function listSharedInboxTemplates(
  db: DatabaseSync,
  aliasId: string
): SharedInboxTemplate[] {
  ensureSharedTemplatesTable(db);
  return db
    .prepare(
      `SELECT id, alias_id, title, body, created_by, created_at
       FROM shared_inbox_templates
       WHERE alias_id = ?
       ORDER BY title ASC`
    )
    .all(aliasId) as unknown as SharedInboxTemplate[];
}

export function createSharedInboxTemplate(
  db: DatabaseSync,
  params: {
    aliasId: string;
    orgId: string;
    title: string;
    body: string;
    createdBy: string;
  }
): SharedInboxTemplate {
  ensureSharedTemplatesTable(db);
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO shared_inbox_templates (id, alias_id, org_id, title, body, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.aliasId,
    params.orgId,
    params.title.trim(),
    params.body.trim(),
    params.createdBy
  );
  return db
    .prepare(
      `SELECT id, alias_id, title, body, created_by, created_at
       FROM shared_inbox_templates
       WHERE id = ?`
    )
    .get(id) as unknown as SharedInboxTemplate;
}

export function deleteSharedInboxTemplate(
  db: DatabaseSync,
  aliasId: string,
  templateId: string
): boolean {
  ensureSharedTemplatesTable(db);
  const res = db
    .prepare(
      "DELETE FROM shared_inbox_templates WHERE id = ? AND alias_id = ?"
    )
    .run(templateId, aliasId);
  return Number(res.changes || 0) > 0;
}
