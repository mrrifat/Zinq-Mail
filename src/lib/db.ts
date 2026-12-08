import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { generateDkimKeyPair } from "./mail/dkim";
import { isCloudEdition } from "./edition";
import { SqliteAdapter, type DbAdapter } from "./storage/db-adapter";
import {
  PostgresAdapter,
  PostgresSyncDb,
} from "./storage/postgres-adapter";
import { runMigrations } from "./migrations";
import { getBlobStorage, migrateBase64Attachments } from "./storage/blob";
import {
  getDefaultLabelsForAccountType,
  getLabelAccountTypeForOrg,
  type LabelAccountType,
} from "./labels/defaults";

const globalForDb = globalThis as unknown as {
  __zinqDb?: DatabaseSync;
  __zinqAdapter?: DbAdapter;
};

export function getDatabaseDriver(): "sqlite" | "postgres" {
  const explicit = (process.env.ZINQ_DB_DRIVER || "").toLowerCase();
  if (explicit === "postgres" || explicit === "postgresql") return "postgres";
  const url = process.env.DATABASE_URL || process.env.ZINQ_DATABASE_URL || "";
  if (/^postgres(ql)?:\/\//i.test(url)) return "postgres";
  if (isCloudEdition() && process.env.ZINQ_ALLOW_SQLITE_IN_CLOUD !== "true") {
    return "postgres";
  }
  return "sqlite";
}

export function assertCloudDatabaseConfigured(): void {
  if (
    isCloudEdition() &&
    process.env.ZINQ_ALLOW_SQLITE_IN_CLOUD !== "true" &&
    !getDatabaseUrl()
  ) {
    throw new Error(
      "Zinq Cloud edition requires PostgreSQL from day one. Set DATABASE_URL=postgresql://... (SQLite is disabled in Cloud mode)."
    );
  }
}

export function getDatabaseUrl(): string {
  return process.env.DATABASE_URL || process.env.ZINQ_DATABASE_URL || "";
}

export function getDbPath(): string {
  return (
    process.env.ZINQ_DB_PATH ||
    path.join(process.cwd(), "data", "zinq.db")
  );
}

function seedInitialData(adapter: DbAdapter) {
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

  backfillDefaultLabelsV2(adapter);
}

function backfillDefaultLabelsV2(adapter: DbAdapter) {
  adapter.execute(`
    CREATE TABLE IF NOT EXISTS zinq_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  const done = adapter.queryOne<{ value: string }>(
    "SELECT value FROM zinq_meta WHERE key = 'labels_v2_backfilled'"
  );
  if (done) return;

  const users = adapter.queryAll<{ id: string; org_id: string | null }>(
    "SELECT id, org_id FROM users"
  );
  for (const u of users) {
    const accountType = getLabelAccountTypeForOrg(u.org_id);
    const defaults = getDefaultLabelsForAccountType(accountType);
    for (const label of defaults) {
      adapter.execute(
        "INSERT OR IGNORE INTO labels (id, user_id, name, color) VALUES (?, ?, ?, ?)",
        crypto.randomUUID(),
        u.id,
        label.name,
        label.color
      );
    }
  }
  adapter.execute(
    "INSERT OR IGNORE INTO zinq_meta (key, value) VALUES ('labels_v2_backfilled', '1')"
  );
}

function initDatabase(db: DatabaseSync): DbAdapter {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
  `);

  const adapter = new SqliteAdapter(db);
  seedInitialData(adapter);
  return adapter;
}

export function getDb(): DatabaseSync {
  if (globalForDb.__zinqDb) {
    return globalForDb.__zinqDb;
  }

  if (getDatabaseDriver() === "postgres") {
    assertCloudDatabaseConfigured();
    const url = getDatabaseUrl();
    if (!url) {
      throw new Error(
        "DATABASE_URL (or ZINQ_DATABASE_URL) must be set when using the postgres driver"
      );
    }
    const pgSync = new PostgresSyncDb(url);
    const adapter = new PostgresAdapter(pgSync);
    seedInitialData(adapter);
    const dbCompat = adapter.asDatabaseSync();
    globalForDb.__zinqDb = dbCompat;
    globalForDb.__zinqAdapter = adapter;
    return dbCompat;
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

export function createDefaultLabelsForUser(
  db: DatabaseSync,
  userId: string,
  options?: { orgId?: string | null; accountType?: LabelAccountType }
) {
  let accountType = options?.accountType;
  if (!accountType) {
    let orgId = options?.orgId;
    if (orgId === undefined) {
      const user = db
        .prepare("SELECT org_id FROM users WHERE id = ?")
        .get(userId) as { org_id?: string | null } | undefined;
      orgId = user?.org_id;
    }
    accountType = getLabelAccountTypeForOrg(orgId);
  }

  const defaults = getDefaultLabelsForAccountType(accountType);
  const stmt = db.prepare(
    "INSERT OR IGNORE INTO labels (id, user_id, name, color) VALUES (?, ?, ?, ?)"
  );
  for (const label of defaults) {
    stmt.run(crypto.randomUUID(), userId, label.name, label.color);
  }
}
