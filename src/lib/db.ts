import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { generateDkimKeyPair } from "./mail/dkim";
import { SqliteAdapter, type DbAdapter } from "./storage/db-adapter";
import { runMigrations } from "./migrations";
import { getBlobStorage, migrateBase64Attachments } from "./storage/blob";

const globalForDb = globalThis as unknown as {
  __zinqDb?: DatabaseSync;
  __zinqAdapter?: DbAdapter;
};

export function getDbPath(): string {
  return (
    process.env.ZINQ_DB_PATH ||
    path.join(process.cwd(), "data", "zinq.db")
  );
}

function initDatabase(db: DatabaseSync): DbAdapter {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
  `);

  const adapter = new SqliteAdapter(db);
  runMigrations(adapter);
  void migrateBase64Attachments(adapter, getBlobStorage()).catch((err) => {
    console.error("[Zinq Storage] Legacy attachment migration failed:", err);
  });

  const domainCount = adapter.queryOne<{ count: number }>(
    "SELECT COUNT(*) as count FROM domains"
  );

  if ((domainCount?.count ?? 0) === 0) {
    let org = adapter.queryOne<{ id: string }>(
      "SELECT id FROM organisations ORDER BY created_at ASC LIMIT 1"
    );
    if (!org) {
      const orgId = "org-default";
      const defaultQuotaMb = Number(process.env.ZINQ_DEFAULT_QUOTA_MB || 5120);
      adapter.execute(
        "INSERT INTO organisations (id, name, slug, default_quota_bytes) VALUES (?, 'Primary Organisation', 'primary', ?)",
        orgId,
        defaultQuotaMb * 1024 * 1024
      );
      org = { id: orgId };
    }

    const defaultDomain = (
      process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local"
    ).toLowerCase();
    const dkim = generateDkimKeyPair("zinq");
    adapter.execute(
      `INSERT INTO domains (id, org_id, name, dkim_selector, dkim_public_key, dkim_private_key, verified)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      crypto.randomUUID(),
      org.id,
      defaultDomain,
      dkim.selector,
      dkim.publicKey,
      dkim.privateKey
    );
  }

  return adapter;
}

export function getDb(): DatabaseSync {
  if (globalForDb.__zinqDb) {
    return globalForDb.__zinqDb;
  }

  const dbPath = getDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  const adapter = initDatabase(db);
  globalForDb.__zinqDb = db;
  globalForDb.__zinqAdapter = adapter;
  return db;
}

export function getDbAdapter(): DbAdapter {
  if (!globalForDb.__zinqAdapter) {
    getDb();
  }
  return globalForDb.__zinqAdapter!;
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
