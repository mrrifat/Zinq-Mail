/**
 * Free-mail abuse controls run by platform staff (permission abuse:write):
 * blocked addresses, domains and IP ranges, and the reserved-names list.
 * Side tables, created lazily. Reserved names start from the built-in list.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isIpAllowed } from "../security/org-policy";
import { isDisposableEmail } from "./disposable-domains";

export const DEFAULT_RESERVED_FREE_USERNAMES = [
  "admin", "administrator", "postmaster", "abuse", "support", "security",
  "noreply", "no-reply", "hostmaster", "webmaster", "billing", "help",
  "root", "paypal", "google", "apple", "microsoft", "amazon", "bank",
  "zinq", "zinqmail", "mailer-daemon", "info", "sales", "contact", "team",
];

export type BlockKind = "email" | "domain" | "ip";

const ensured = new WeakSet<object>();
export function ensureFreeControlTables(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS free_signup_blocks (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      value TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (kind, value)
    );
    CREATE TABLE IF NOT EXISTS reserved_free_names (
      name TEXT PRIMARY KEY,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);
  const n = db.prepare("SELECT COUNT(*) AS n FROM reserved_free_names").get() as { n: number | string };
  if (Number(n.n) === 0) {
    const ins = db.prepare(
      "INSERT INTO reserved_free_names (name, created_by, created_at) VALUES (?, 'built-in', ?) ON CONFLICT (name) DO NOTHING"
    );
    const now = new Date().toISOString();
    for (const name of DEFAULT_RESERVED_FREE_USERNAMES) ins.run(name, now);
  }
  ensured.add(db);
}

export function isReservedFreeName(db: DatabaseSync, name: string): boolean {
  ensureFreeControlTables(db);
  return Boolean(db.prepare("SELECT 1 FROM reserved_free_names WHERE name = ?").get(name.trim().toLowerCase()));
}

export function listReservedNames(db: DatabaseSync): string[] {
  ensureFreeControlTables(db);
  return (db.prepare("SELECT name FROM reserved_free_names ORDER BY name").all() as Array<{ name: string }>).map((r) => r.name);
}

export function addReservedName(db: DatabaseSync, name: string, by: string): boolean {
  ensureFreeControlTables(db);
  const clean = name.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(clean)) return false;
  db.prepare("INSERT INTO reserved_free_names (name, created_by, created_at) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING").run(
    clean,
    by,
    new Date().toISOString()
  );
  return true;
}

export function removeReservedName(db: DatabaseSync, name: string) {
  ensureFreeControlTables(db);
  db.prepare("DELETE FROM reserved_free_names WHERE name = ?").run(name.trim().toLowerCase());
}

export interface BlockRow {
  id: string;
  kind: BlockKind;
  value: string;
  reason: string;
  created_by: string;
  created_at: string;
}

export function listBlocks(db: DatabaseSync): BlockRow[] {
  ensureFreeControlTables(db);
  return db.prepare("SELECT * FROM free_signup_blocks ORDER BY created_at DESC").all() as BlockRow[];
}

export function normalizeBlock(kind: BlockKind, raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (kind === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
  if (kind === "domain") {
    const d = v.replace(/^@/, "");
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
  }
  // IP or CIDR range, checked with the same matcher as org IP allowlists.
  return /^[0-9a-f:.]+(\/\d{1,3})?$/.test(v) && isIpAllowed(v.split("/")[0], [v]) ? v : null;
}

export function addBlock(db: DatabaseSync, kind: BlockKind, value: string, reason: string, by: string): BlockRow | null {
  ensureFreeControlTables(db);
  const clean = normalizeBlock(kind, value);
  if (!clean) return null;
  db.prepare(
    `INSERT INTO free_signup_blocks (id, kind, value, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (kind, value) DO UPDATE SET reason = EXCLUDED.reason`
  ).run(crypto.randomUUID(), kind, clean, reason.trim(), by, new Date().toISOString());
  return db.prepare("SELECT * FROM free_signup_blocks WHERE kind = ? AND value = ?").get(kind, clean) as BlockRow;
}

export function removeBlock(db: DatabaseSync, id: string): BlockRow | null {
  ensureFreeControlTables(db);
  const row = db.prepare("SELECT * FROM free_signup_blocks WHERE id = ?").get(id) as BlockRow | undefined;
  if (!row) return null;
  db.prepare("DELETE FROM free_signup_blocks WHERE id = ?").run(id);
  return row;
}

export function isIpBlocked(db: DatabaseSync, ip: string): boolean {
  ensureFreeControlTables(db);
  const ranges = (db.prepare("SELECT value FROM free_signup_blocks WHERE kind = 'ip'").all() as Array<{ value: string }>).map(
    (r) => r.value
  );
  return ranges.length > 0 && Boolean(ip) && isIpAllowed(ip, ranges);
}

/** Why an email address may not be used (sign-up contact, recovery email), or null. */
export function emailRefusal(db: DatabaseSync, email: string): string | null {
  const clean = email.trim().toLowerCase();
  if (isDisposableEmail(clean)) return "Throwaway email addresses can't be used. Use an address you keep.";
  ensureFreeControlTables(db);
  const domain = clean.split("@")[1] || "";
  const hit = db
    .prepare("SELECT 1 FROM free_signup_blocks WHERE (kind = 'email' AND value = ?) OR (kind = 'domain' AND value = ?)")
    .get(clean, domain);
  return hit ? "This email address can't be used. Contact support@zinqmail.com if you think this is a mistake." : null;
}
