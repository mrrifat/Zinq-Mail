import type { DatabaseSync } from "node:sqlite";
import { createDefaultLabelsForUser } from "../db";

let tablesEnsured = false;

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  return cols.some((c) => c.name === column);
}

/**
 * Lazily creates the side tables needed for shared org labels, auto-label
 * provenance/feedback, domain learning, and one-off label migration state.
 * Safe for both SQLite and Postgres (via postgres-adapter).
 */
export function ensureLabelSystemTables(db: DatabaseSync): void {
  if (tablesEnsured) return;

  db.exec(`
    CREATE TABLE IF NOT EXISTS org_labels (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#2563EB',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(org_id, name)
    );
    CREATE INDEX IF NOT EXISTS idx_org_labels_org ON org_labels(org_id);

    CREATE TABLE IF NOT EXISTS message_org_labels (
      message_id TEXT NOT NULL,
      org_label_id TEXT NOT NULL,
      applied_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, org_label_id)
    );
    CREATE INDEX IF NOT EXISTS idx_msg_org_labels_label ON message_org_labels(org_label_id);

    CREATE TABLE IF NOT EXISTS message_label_meta (
      message_id TEXT NOT NULL,
      label_id TEXT NOT NULL,
      is_auto INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, label_id)
    );

    CREATE TABLE IF NOT EXISTS auto_label_feedback (
      user_id TEXT NOT NULL,
      sender_email TEXT NOT NULL,
      label_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, sender_email, label_name)
    );

    CREATE TABLE IF NOT EXISTS label_domain_history (
      user_id TEXT NOT NULL,
      sender_domain TEXT NOT NULL,
      label_name TEXT NOT NULL,
      manual_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, sender_domain, label_name)
    );

    CREATE TABLE IF NOT EXISTS system_oneoff_tasks (
      key TEXT PRIMARY KEY,
      ran_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  if (!hasColumn(db, "contacts", "is_client")) {
    db.exec("ALTER TABLE contacts ADD COLUMN is_client INTEGER NOT NULL DEFAULT 0");
  }

  tablesEnsured = true;
}

/**
 * Resets existing mailboxes' labels once to the 3-label starter set without
 * touching any messages, and backfills `storage_used_bytes` if 0 with mail.
 */
export function ensureExistingMailboxesLabelsReset(db: DatabaseSync): void {
  ensureLabelSystemTables(db);

  const already = db
    .prepare("SELECT key FROM system_oneoff_tasks WHERE key = 'labels_reset_v2'")
    .get() as { key: string } | undefined;
  if (already) return;

  const users = db
    .prepare("SELECT id, org_id, storage_used_bytes FROM users")
    .all() as Array<{
    id: string;
    org_id: string | null;
    storage_used_bytes: number;
  }>;

  if (users.length > 0) {
    // Only delete labels & re-seed with the 3-label starter set; messages are untouched.
    db.exec("DELETE FROM message_labels");
    db.exec("DELETE FROM message_label_meta");
    db.exec("DELETE FROM labels");

    for (const u of users) {
      createDefaultLabelsForUser(db, u.id, { orgId: u.org_id });

      if (!u.storage_used_bytes || u.storage_used_bytes <= 0) {
        const msgSizeRow = db
          .prepare(
            `SELECT COALESCE(SUM(LENGTH(text_body) + LENGTH(html_body)), 0) as body_bytes
             FROM messages WHERE user_id = ?`
          )
          .get(u.id) as { body_bytes: number } | undefined;
        const attSizeRow = db
          .prepare(
            `SELECT COALESCE(SUM(a.size), 0) as att_bytes
             FROM attachments a
             JOIN messages m ON m.id = a.message_id
             WHERE m.user_id = ?`
          )
          .get(u.id) as { att_bytes: number } | undefined;

        const computed =
          Number(msgSizeRow?.body_bytes || 0) + Number(attSizeRow?.att_bytes || 0);
        if (computed > 0) {
          db.prepare("UPDATE users SET storage_used_bytes = ? WHERE id = ?").run(
            computed,
            u.id
          );
        }
      }
    }
  }

  db.prepare(
    "INSERT OR IGNORE INTO system_oneoff_tasks (key) VALUES ('labels_reset_v2')"
  ).run();
}

export function resetLabelSchemaCacheForTests(): void {
  tablesEnsured = false;
}
