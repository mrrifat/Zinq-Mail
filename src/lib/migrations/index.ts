import type { DbAdapter } from "../storage/db-adapter";

export interface Migration {
  version: number;
  name: string;
  up(db: DbAdapter): void;
}

function hasColumn(db: DbAdapter, table: string, column: string): boolean {
  const cols = db.queryAll<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

function addColumnIfMissing(
  db: DbAdapter,
  table: string,
  column: string,
  definition: string
) {
  if (!hasColumn(db, table, column)) {
    db.execRaw(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "001_initial_schema",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS domains (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          dkim_selector TEXT NOT NULL DEFAULT 'zinq',
          dkim_public_key TEXT NOT NULL,
          dkim_private_key TEXT NOT NULL,
          verified INTEGER NOT NULL DEFAULT 0,
          catch_all_user_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          domain_id TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          signature TEXT NOT NULL DEFAULT '',
          avatar_color TEXT NOT NULL DEFAULT '#4f46e5',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (domain_id) REFERENCES domains(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS labels (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#6366f1',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, name),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          thread_id TEXT NOT NULL,
          folder TEXT NOT NULL DEFAULT 'inbox',
          from_email TEXT NOT NULL,
          from_name TEXT NOT NULL DEFAULT '',
          to_emails TEXT NOT NULL DEFAULT '[]',
          cc_emails TEXT NOT NULL DEFAULT '[]',
          bcc_emails TEXT NOT NULL DEFAULT '[]',
          subject TEXT NOT NULL DEFAULT '(No subject)',
          snippet TEXT NOT NULL DEFAULT '',
          text_body TEXT NOT NULL DEFAULT '',
          html_body TEXT NOT NULL DEFAULT '',
          is_read INTEGER NOT NULL DEFAULT 0,
          is_starred INTEGER NOT NULL DEFAULT 0,
          message_id_header TEXT NOT NULL DEFAULT '',
          in_reply_to TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS message_labels (
          message_id TEXT NOT NULL,
          label_id TEXT NOT NULL,
          PRIMARY KEY (message_id, label_id),
          FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
          FOREIGN KEY (label_id) REFERENCES labels(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS attachments (
          id TEXT PRIMARY KEY,
          message_id TEXT NOT NULL,
          filename TEXT NOT NULL,
          content_type TEXT NOT NULL,
          size INTEGER NOT NULL,
          content_base64 TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_messages_user_folder ON messages(user_id, folder, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id);
      `);
    },
  },
  {
    version: 2,
    name: "002_phase0_security_storage",
    up(db) {
      addColumnIfMissing(db, "users", "totp_secret", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(
        db,
        "users",
        "totp_enabled",
        "INTEGER NOT NULL DEFAULT 0"
      );

      addColumnIfMissing(
        db,
        "messages",
        "raw_storage_key",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "messages",
        "auth_spf",
        "TEXT NOT NULL DEFAULT 'none'"
      );
      addColumnIfMissing(
        db,
        "messages",
        "auth_dkim",
        "TEXT NOT NULL DEFAULT 'none'"
      );
      addColumnIfMissing(
        db,
        "messages",
        "auth_dmarc",
        "TEXT NOT NULL DEFAULT 'none'"
      );
      addColumnIfMissing(
        db,
        "messages",
        "spam_score",
        "REAL NOT NULL DEFAULT 0"
      );
      addColumnIfMissing(
        db,
        "messages",
        "spam_reasons",
        "TEXT NOT NULL DEFAULT '[]'"
      );

      addColumnIfMissing(
        db,
        "attachments",
        "storage_key",
        "TEXT NOT NULL DEFAULT ''"
      );

      db.execRaw(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          user_agent TEXT NOT NULL DEFAULT '',
          ip TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
          revoked_at TEXT,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      `);
    },
  },
  {
    version: 3,
    name: "003_organisations_and_routing",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS organisations (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          default_quota_bytes INTEGER NOT NULL DEFAULT 5368709120,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS aliases (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          domain_id TEXT NOT NULL,
          address TEXT NOT NULL UNIQUE,
          type TEXT NOT NULL DEFAULT 'alias',
          targets TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE,
          FOREIGN KEY (domain_id) REFERENCES domains(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS shared_inbox_members (
          alias_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          PRIMARY KEY (alias_id, user_id),
          FOREIGN KEY (alias_id) REFERENCES aliases(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS auto_reply_log (
          user_id TEXT NOT NULL,
          sender_email TEXT NOT NULL,
          replied_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, sender_email)
        );
      `);

      addColumnIfMissing(db, "domains", "org_id", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "users", "org_id", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(
        db,
        "users",
        "status",
        "TEXT NOT NULL DEFAULT 'active'"
      );
      addColumnIfMissing(
        db,
        "users",
        "storage_quota_bytes",
        "INTEGER NOT NULL DEFAULT 5368709120"
      );
      addColumnIfMissing(
        db,
        "users",
        "storage_used_bytes",
        "INTEGER NOT NULL DEFAULT 0"
      );
      addColumnIfMissing(
        db,
        "users",
        "forward_to",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "users",
        "auto_reply_enabled",
        "INTEGER NOT NULL DEFAULT 0"
      );
      addColumnIfMissing(
        db,
        "users",
        "auto_reply_subject",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "users",
        "auto_reply_body",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "messages",
        "shared_alias_id",
        "TEXT NOT NULL DEFAULT ''"
      );

      // Ensure a default organisation exists and backfill existing domains/users
      let org = db.queryOne<{ id: string }>(
        "SELECT id FROM organisations ORDER BY created_at ASC LIMIT 1"
      );
      if (!org) {
        const orgId = "org-default";
        db.execute(
          "INSERT INTO organisations (id, name, slug) VALUES (?, 'Primary Organisation', 'primary')",
          orgId
        );
        org = { id: orgId };
      }

      db.execute(
        "UPDATE domains SET org_id = ? WHERE org_id = ''",
        org.id
      );
      db.execute("UPDATE users SET org_id = ? WHERE org_id = ''", org.id);
      // Promote legacy 'user' to 'member' and first 'admin' to 'owner'
      db.execute("UPDATE users SET role = 'member' WHERE role = 'user'");
      const firstAdmin = db.queryOne<{ id: string }>(
        "SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
      );
      if (firstAdmin) {
        db.execute(
          "UPDATE users SET role = 'owner' WHERE id = ?",
          firstAdmin.id
        );
      }
    },
  },
];

export function runMigrations(db: DbAdapter): number[] {
  db.execRaw(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    db
      .queryAll<{ version: number }>("SELECT version FROM schema_migrations")
      .map((r) => r.version)
  );

  const newlyApplied: number[] = [];
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      migration.up(db);
      db.execute(
        "INSERT INTO schema_migrations (version, name) VALUES (?, ?)",
        migration.version,
        migration.name
      );
    });
    newlyApplied.push(migration.version);
  }

  return newlyApplied;
}
