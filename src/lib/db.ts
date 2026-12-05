import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { generateDkimKeyPair } from "./mail/dkim";

const globalForDb = globalThis as unknown as {
  __enveloDb?: DatabaseSync;
};

export function getDbPath(): string {
  return (
    process.env.ENVELO_DB_PATH ||
    path.join(process.cwd(), "data", "envelo.db")
  );
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS domains (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      dkim_selector TEXT NOT NULL DEFAULT 'envelo',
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
      content_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_user_folder ON messages(user_id, folder, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id);
  `);

  // Seed default domain if none exist
  const domainCount = db
    .prepare("SELECT COUNT(*) as count FROM domains")
    .get() as { count: number };

  if (domainCount.count === 0) {
    const defaultDomain = (
      process.env.ENVELO_DEFAULT_DOMAIN || "envelo.local"
    ).toLowerCase();
    const dkim = generateDkimKeyPair("envelo");
    db.prepare(
      `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified)
       VALUES (?, ?, ?, ?, ?, 1)`
    ).run(
      crypto.randomUUID(),
      defaultDomain,
      dkim.selector,
      dkim.publicKey,
      dkim.privateKey
    );
  }
}

export function getDb(): DatabaseSync {
  if (globalForDb.__enveloDb) {
    return globalForDb.__enveloDb;
  }

  const dbPath = getDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  initSchema(db);
  globalForDb.__enveloDb = db;
  return db;
}

export function createDefaultLabelsForUser(db: DatabaseSync, userId: string) {
  const defaults = [
    { name: "Work", color: "#3b82f6" },
    { name: "Personal", color: "#10b981" },
    { name: "Receipts", color: "#f59e0b" },
    { name: "Important", color: "#ef4444" },
  ];
  const stmt = db.prepare(
    "INSERT OR IGNORE INTO labels (id, user_id, name, color) VALUES (?, ?, ?, ?)"
  );
  for (const label of defaults) {
    stmt.run(crypto.randomUUID(), userId, label.name, label.color);
  }
}
