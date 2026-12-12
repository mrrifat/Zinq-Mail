/**
 * "Delete my account" for Zinq Free and Zinq Personal users.
 *
 * Asking suspends the account at once (sessions and app passwords revoked),
 * then a 14-day grace period runs. The person can cancel from the emailed
 * link or by signing in. After the grace period the worker purges every row
 * and blob that belongs to the user.
 *
 * Deleted addresses are never handed out again (`retired_addresses`), like
 * Gmail and Proton: otherwise a stranger could receive the old owner's
 * password resets. Only the address is kept there, and a minimal deletion
 * record (user id, email hash, dates) stays in `account_deletions`.
 *
 * Side tables, created lazily (AGENTS.md rule 5). Postgres-safe SQL only.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDatabaseDriver } from "../db";
import { FREE_ORG_ID } from "../free/constants";
import { getBlobStorage, type BlobStorage } from "../storage/blob";
import type { SystemEmail } from "../mail/system-email";

export const ACCOUNT_DELETE_GRACE_DAYS = 14;
/** The reminder email goes out this many days before the purge. */
export const ACCOUNT_DELETE_REMINDER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Answers to "Why are you leaving?" (optional). */
export const DELETE_REASONS = {
  other_address: "I use another email address",
  not_using: "I don't use it any more",
  missing_features: "Missing features I need",
  spam: "Too much spam",
  hard_to_use: "Hard to use",
  privacy: "Privacy concerns",
  other: "Something else",
} as const;
export type DeleteReason = keyof typeof DELETE_REASONS;

/** Rows here are records, not user content: the purge keeps them. */
export const KEEP_TABLES = new Set([
  "users",
  "account_deletions",
  "org_deletions",
  "gdpr_requests",
  "audit_logs",
  "platform_audit_log",
  "retired_addresses",
]);

const ensuredDbs = new WeakSet<object>();
export function ensureDeletionTables(db: DatabaseSync) {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS account_deletions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      email_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      prev_status TEXT NOT NULL DEFAULT 'active',
      cancel_token_hash TEXT,
      requested_at TEXT NOT NULL,
      purge_after TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_account_deletions_user ON account_deletions(user_id, status);
    CREATE TABLE IF NOT EXISTS retired_addresses (
      address TEXT PRIMARY KEY,
      retired_at TEXT NOT NULL
    );
  `);
  // Added after the table first shipped (2026-12-12).
  const cols = new Set(
    (db.prepare("PRAGMA table_info(account_deletions)").all() as Array<{ name: string }>).map((c) => c.name)
  );
  // reason: optional "why are you leaving" answer. notify_email: where the
  // reminder and "deleted" emails go; cleared once the deletion is over.
  for (const [col, def] of [
    ["reason", "TEXT NOT NULL DEFAULT ''"],
    ["notify_email", "TEXT"],
    ["reminder_token_hash", "TEXT"],
    ["reminder_sent_at", "TEXT"],
  ] as const) {
    if (!cols.has(col)) db.exec(`ALTER TABLE account_deletions ADD COLUMN ${col} ${def}`);
  }
  ensuredDbs.add(db);
}

function sha256(v: string): string {
  return crypto.createHash("sha256").update(v).digest("hex");
}

export function hashEmail(email: string): string {
  return sha256(email.trim().toLowerCase());
}

export function isAddressRetired(db: DatabaseSync, address: string): boolean {
  ensureDeletionTables(db);
  return Boolean(
    db.prepare("SELECT 1 FROM retired_addresses WHERE address = ?").get(address.trim().toLowerCase())
  );
}

export function retireAddresses(db: DatabaseSync, addresses: string[], now = new Date()) {
  ensureDeletionTables(db);
  const ins = db.prepare(
    "INSERT INTO retired_addresses (address, retired_at) VALUES (?, ?) ON CONFLICT (address) DO NOTHING"
  );
  for (const a of new Set(addresses.map((x) => x.trim().toLowerCase()).filter(Boolean))) {
    ins.run(a, now.toISOString());
  }
}

export type DeleteEligibility =
  | { allowed: true }
  | { allowed: false; reason: "member" | "last_owner" | "owner" };

/**
 * Only people in the shared Zinq Free organization delete their own account.
 * In a business organization the admins remove mailboxes, and the last owner
 * deletes the organization instead.
 */
export function selfDeleteEligibility(
  db: DatabaseSync,
  user: { id: string; org_id: string; role: string }
): DeleteEligibility {
  if (user.org_id === FREE_ORG_ID) return { allowed: true };
  if (user.role === "owner") {
    const row = db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE org_id = ? AND role = 'owner' AND status = 'active'")
      .get(user.org_id) as { n: number | string } | undefined;
    return { allowed: false, reason: Number(row?.n ?? 0) <= 1 ? "last_owner" : "owner" };
  }
  return { allowed: false, reason: "member" };
}

export interface DeletionRow {
  id: string;
  user_id: string;
  org_id: string;
  status: "scheduled" | "cancelled" | "purged";
  prev_status: string;
  requested_at: string;
  purge_after: string;
  completed_at: string | null;
  reason?: string;
  notify_email?: string | null;
  reminder_sent_at?: string | null;
}

export function getScheduledDeletion(db: DatabaseSync, userId: string): DeletionRow | null {
  ensureDeletionTables(db);
  return (
    (db
      .prepare(
        "SELECT * FROM account_deletions WHERE user_id = ? AND status = 'scheduled' ORDER BY requested_at DESC LIMIT 1"
      )
      .get(userId) as DeletionRow | undefined) ?? null
  );
}

/**
 * Suspend the account, revoke every way in and start the grace period.
 * Returns the raw cancel token (only its hash is stored).
 */
export function scheduleAccountDeletion(
  db: DatabaseSync,
  user: { id: string; org_id: string; email: string },
  now = new Date(),
  opts: { reason?: string; notifyEmail?: string } = {}
): { purgeAfter: string; cancelToken: string } {
  ensureDeletionTables(db);
  const existing = getScheduledDeletion(db, user.id);
  const cancelToken = crypto.randomBytes(32).toString("base64url");
  if (existing) {
    db.prepare("UPDATE account_deletions SET cancel_token_hash = ?, notify_email = ? WHERE id = ?").run(
      sha256(cancelToken),
      opts.notifyEmail || existing.notify_email || null,
      existing.id
    );
    return { purgeAfter: existing.purge_after, cancelToken };
  }
  const prev = db.prepare("SELECT status FROM users WHERE id = ?").get(user.id) as { status: string } | undefined;
  const purgeAfter = new Date(now.getTime() + ACCOUNT_DELETE_GRACE_DAYS * DAY_MS).toISOString();
  db.prepare(
    `INSERT INTO account_deletions (id, user_id, org_id, email_hash, status, prev_status, cancel_token_hash, requested_at, purge_after, reason, notify_email)
     VALUES (?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    user.id,
    user.org_id,
    hashEmail(user.email),
    prev?.status && prev.status !== "suspended" ? prev.status : "active",
    sha256(cancelToken),
    now.toISOString(),
    purgeAfter,
    cleanReason(opts.reason),
    opts.notifyEmail || null
  );
  db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(user.id);
  db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(
    now.toISOString(),
    user.id
  );
  db.prepare("DELETE FROM app_passwords WHERE user_id = ?").run(user.id);
  return { purgeAfter, cancelToken };
}

/** "code" or "code: note", trimmed; unknown codes are dropped. */
export function cleanReason(raw?: string): string {
  if (!raw) return "";
  const [code, ...rest] = raw.split(":");
  if (!(code in DELETE_REASONS)) return "";
  const note = rest.join(":").replace(/\s+/g, " ").trim().slice(0, 500);
  return note ? `${code}: ${note}` : code;
}

/** Cancel by the emailed token. Returns the user id when it worked. */
export function cancelDeletionByToken(db: DatabaseSync, token: string): string | null {
  ensureDeletionTables(db);
  if (!token || token.length < 20) return null;
  const row = db
    .prepare(
      "SELECT * FROM account_deletions WHERE (cancel_token_hash = ? OR reminder_token_hash = ?) AND status = 'scheduled'"
    )
    .get(sha256(token), sha256(token)) as DeletionRow | undefined;
  if (!row) return null;
  restore(db, row);
  return row.user_id;
}

/** Cancel for a user who proved who they are (signed in with their password). */
export function cancelDeletionForUser(db: DatabaseSync, userId: string): boolean {
  const row = getScheduledDeletion(db, userId);
  if (!row) return false;
  restore(db, row);
  return true;
}

function restore(db: DatabaseSync, row: DeletionRow) {
  db.prepare(
    "UPDATE account_deletions SET status = 'cancelled', cancel_token_hash = NULL, reminder_token_hash = NULL, notify_email = NULL, completed_at = ? WHERE id = ?"
  ).run(new Date().toISOString(), row.id);
  db.prepare("UPDATE users SET status = ? WHERE id = ?").run(row.prev_status || "active", row.user_id);
}

/** Every table in the database that has this column. */
export function tablesWithColumn(db: DatabaseSync, column: string): string[] {
  if (getDatabaseDriver() === "postgres") {
    const rows = db
      .prepare(
        "SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = ?"
      )
      .all(column) as Array<{ t: string }>;
    return [...new Set(rows.map((r) => r.t))];
  }
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  return tables
    .filter((t) => /^[A-Za-z0-9_]+$/.test(t.name))
    .filter((t) =>
      (db.prepare(`PRAGMA table_info(${t.name})`).all() as Array<{ name: string }>).some((c) => c.name === column)
    )
    .map((t) => t.name);
}

function blobStores(): BlobStorage[] {
  // Default store plus both regions: mail may sit in either.
  return [getBlobStorage("us"), getBlobStorage("eu"), getBlobStorage()];
}

async function deleteBlob(key: string): Promise<void> {
  for (const store of blobStores()) {
    try {
      await store.delete(key);
    } catch {
      // Missing in this store; try the next.
    }
  }
}

/** Addresses that belong to the user: the mailbox plus held and Personal aliases. */
function userAddresses(db: DatabaseSync, email: string): { addresses: string[]; aliasIds: string[] } {
  const lower = email.toLowerCase();
  const rows = db
    .prepare("SELECT id, address, targets FROM aliases WHERE org_id = ? AND lower(targets) LIKE ?")
    .all(FREE_ORG_ID, `%${lower}%`) as Array<{ id: string; address: string; targets: string }>;
  const mine = rows.filter((r) => {
    try {
      const t = (JSON.parse(r.targets) as string[]).map((x) => x.toLowerCase());
      return t.length === 1 && t[0] === lower;
    } catch {
      return false;
    }
  });
  return { addresses: [lower, ...mine.map((r) => r.address.toLowerCase())], aliasIds: mine.map((r) => r.id) };
}

/**
 * Permanently remove everything that belongs to one user. Blobs first, then
 * rows keyed by the user's messages, then rows keyed by user_id, then the user.
 */
export async function purgeUserData(
  db: DatabaseSync,
  userId: string,
  opts: { retire?: boolean } = {}
): Promise<{ messages: number; blobs: number; addresses: string[] }> {
  ensureDeletionTables(db);
  const user = db.prepare("SELECT id, email, org_id FROM users WHERE id = ?").get(userId) as
    | { id: string; email: string; org_id: string }
    | undefined;
  if (!user) return { messages: 0, blobs: 0, addresses: [] };

  const { addresses, aliasIds } = user.org_id === FREE_ORG_ID ? userAddresses(db, user.email) : { addresses: [user.email.toLowerCase()], aliasIds: [] };

  const msgs = db.prepare("SELECT id, raw_storage_key FROM messages WHERE user_id = ?").all(userId) as Array<{
    id: string;
    raw_storage_key: string | null;
  }>;
  const keys = new Set<string>();
  for (const m of msgs) {
    if (m.raw_storage_key) keys.add(m.raw_storage_key);
  }
  const atts = db
    .prepare("SELECT a.storage_key FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.user_id = ?")
    .all(userId) as Array<{ storage_key: string | null }>;
  for (const a of atts) if (a.storage_key) keys.add(a.storage_key);
  try {
    const q = db.prepare("SELECT raw_blob_key FROM quarantined_messages WHERE user_id = ?").all(userId) as Array<{
      raw_blob_key: string;
    }>;
    for (const r of q) if (r.raw_blob_key) keys.add(r.raw_blob_key);
  } catch {
    // No quarantine table on this install.
  }

  let blobs = 0;
  for (const key of keys) {
    // Never remove a blob another user's message still points at.
    const shared = db
      .prepare("SELECT 1 FROM messages WHERE raw_storage_key = ? AND user_id <> ? LIMIT 1")
      .get(key, userId);
    if (shared) continue;
    await deleteBlob(key);
    blobs++;
  }

  const msgIds = msgs.map((m) => m.id);
  for (const table of tablesWithColumn(db, "message_id")) {
    if (KEEP_TABLES.has(table) || table === "messages") continue;
    for (let i = 0; i < msgIds.length; i += 200) {
      const chunk = msgIds.slice(i, i + 200);
      try {
        db.prepare(`DELETE FROM ${table} WHERE message_id IN (${chunk.map(() => "?").join(",")})`).run(...chunk);
      } catch (err) {
        console.warn(`[account-delete] ${table}:`, err instanceof Error ? err.message : err);
      }
    }
  }
  for (const table of tablesWithColumn(db, "user_id")) {
    if (KEEP_TABLES.has(table)) continue;
    try {
      db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
    } catch (err) {
      console.warn(`[account-delete] ${table}:`, err instanceof Error ? err.message : err);
    }
  }
  for (const id of aliasIds) db.prepare("DELETE FROM aliases WHERE id = ?").run(id);
  try {
    db.prepare("DELETE FROM mailbox_delegations WHERE owner_user_id = ? OR delegate_user_id = ?").run(userId, userId);
  } catch {
    // Table not created on this install yet.
  }

  // Free addresses are never reused. A business keeps its own domain, so an
  // organisation's deletion doesn't retire its addresses.
  if (opts.retire !== false) retireAddresses(db, addresses);
  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  return { messages: msgIds.length, blobs, addresses };
}

type Notifier = (mail: SystemEmail) => Promise<boolean>;

async function defaultNotifier(mail: SystemEmail): Promise<boolean> {
  const { sendSystemEmail } = await import("../mail/system-email");
  return sendSystemEmail(mail);
}

function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * Worker job: a few days before the purge, remind the person (at the address
 * they gave when they asked) with a fresh cancel link.
 */
export async function sendDeletionReminders(
  db: DatabaseSync,
  now = new Date(),
  notify: Notifier = defaultNotifier
): Promise<{ reminded: number }> {
  ensureDeletionTables(db);
  const soon = new Date(now.getTime() + ACCOUNT_DELETE_REMINDER_DAYS * DAY_MS).toISOString();
  const rows = db
    .prepare(
      `SELECT * FROM account_deletions
       WHERE status = 'scheduled' AND reminder_sent_at IS NULL AND notify_email IS NOT NULL
         AND purge_after <= ? AND purge_after > ?
       ORDER BY purge_after LIMIT 50`
    )
    .all(soon, now.toISOString()) as DeletionRow[];
  let reminded = 0;
  for (const row of rows) {
    const user = db.prepare("SELECT email FROM users WHERE id = ?").get(row.user_id) as { email: string } | undefined;
    const token = crypto.randomBytes(32).toString("base64url");
    // Mark first, so a slow mail server never means two reminders.
    db.prepare("UPDATE account_deletions SET reminder_sent_at = ?, reminder_token_hash = ? WHERE id = ?").run(
      now.toISOString(),
      sha256(token),
      row.id
    );
    if (!user || !row.notify_email) continue;
    const { webmailUrl } = await import("../mail/system-email");
    const ok = await notify({
      to: row.notify_email,
      subject: "Your Zinq Mail account will be deleted soon",
      paragraphs: [
        `On ${longDate(row.purge_after)} we'll permanently delete ${user.email} with all its mail, contacts and settings.`,
        "If you want to keep it, cancel now. After that date it can't be undone.",
      ],
      action: { label: "Keep my account", url: `${webmailUrl()}/account/cancel-deletion?token=${token}` },
      footnote: "You're getting this because you asked to delete this account. If that's still what you want, you don't need to do anything.",
    });
    if (ok) reminded++;
  }
  return { reminded };
}

/** Worker job: purge every account whose grace period is over. */
export async function purgeDueAccountDeletions(
  db: DatabaseSync,
  now = new Date(),
  notify: Notifier = defaultNotifier
): Promise<{ purged: number }> {
  ensureDeletionTables(db);
  const due = db
    .prepare("SELECT * FROM account_deletions WHERE status = 'scheduled' AND purge_after <= ? ORDER BY purge_after LIMIT 20")
    .all(now.toISOString()) as DeletionRow[];
  let purged = 0;
  for (const row of due) {
    try {
      const before = db.prepare("SELECT email FROM users WHERE id = ?").get(row.user_id) as { email: string } | undefined;
      await purgeUserData(db, row.user_id);
      db.prepare(
        "UPDATE account_deletions SET status = 'purged', cancel_token_hash = NULL, reminder_token_hash = NULL, notify_email = NULL, completed_at = ? WHERE id = ?"
      ).run(new Date().toISOString(), row.id);
      purged++;
      if (row.notify_email && before) {
        await notify({
          to: row.notify_email,
          subject: "Your Zinq Mail account has been deleted",
          paragraphs: [
            `${before.email} and all its mail, contacts and settings have now been permanently deleted. Any copies in our backups will be gone within 30 days.`,
            "This address won't be given to anyone else. Thanks for trying Zinq Mail.",
          ],
          footnote: "This is the last email we'll send about this account. We don't keep this address.",
        }).catch(() => false);
      }
    } catch (err) {
      console.error("[account-delete] purge failed for", row.id, err);
    }
  }
  return { purged };
}
