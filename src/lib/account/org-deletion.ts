/**
 * Delete an organisation: started by its owner (Admin > Settings) or by a
 * platform owner. The organisation is suspended at once (no sending, no new
 * mailboxes; mail still arrives and people can still sign in to export),
 * any Creem subscription is cancelled, and after 30 days the worker removes
 * every mailbox, message, blob, domain (also from Mailgun) and org row.
 * The deletion record stays in org_deletions.
 *
 * A third kind, "plan_ended", is scheduled by the worker (plan-ended.ts) when
 * a paid plan ran out. It changes nothing until its day and stops by itself
 * when the organisation pays again.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";
import { isOrgUnderLegalHold } from "../mail/message-cleanup";
import { KEEP_TABLES, purgeUserData, tablesWithColumn } from "./deletion";

export const ORG_DELETE_GRACE_DAYS = 30;
const PROTECTED_ORGS = new Set([FREE_ORG_ID, "org-default"]);

export interface OrgDeletionRow {
  id: string;
  org_id: string;
  org_name: string;
  status: "scheduled" | "cancelled" | "purged";
  prev_status: string;
  requested_by: string;
  requested_kind: "owner" | "staff" | "plan_ended";
  reason: string;
  requested_at: string;
  purge_after: string;
  completed_at: string | null;
}

const ensured = new WeakSet<object>();
export function ensureOrgDeletionTable(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`CREATE TABLE IF NOT EXISTS org_deletions (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    org_name TEXT NOT NULL,
    status TEXT NOT NULL,
    prev_status TEXT NOT NULL DEFAULT 'active',
    requested_by TEXT NOT NULL,
    requested_kind TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    requested_at TEXT NOT NULL,
    purge_after TEXT NOT NULL,
    completed_at TEXT
  )`);
  ensured.add(db);
}

export function getScheduledOrgDeletion(db: DatabaseSync, orgId: string): OrgDeletionRow | null {
  ensureOrgDeletionTable(db);
  return (
    (db
      .prepare("SELECT * FROM org_deletions WHERE org_id = ? AND status = 'scheduled' ORDER BY requested_at DESC LIMIT 1")
      .get(orgId) as OrgDeletionRow | undefined) ?? null
  );
}

export function canDeleteOrg(orgId: string): boolean {
  return Boolean(orgId) && !PROTECTED_ORGS.has(orgId);
}

/** The organisation's name must be typed exactly (spaces and case ignored at the ends). */
export function orgNameMatches(db: DatabaseSync, orgId: string, typed: string): boolean {
  const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(orgId) as { name: string } | undefined;
  return Boolean(org) && org!.name.trim().toLowerCase() === typed.trim().toLowerCase();
}

export function scheduleOrgDeletion(
  db: DatabaseSync,
  orgId: string,
  by: { email: string; kind: OrgDeletionRow["requested_kind"]; reason?: string },
  now = new Date()
): OrgDeletionRow {
  ensureOrgDeletionTable(db);
  if (!canDeleteOrg(orgId)) throw new Error("This organisation can't be deleted");
  const existing = getScheduledOrgDeletion(db, orgId);
  if (existing) return existing;
  const org = db.prepare("SELECT name, status FROM organisations WHERE id = ?").get(orgId) as
    | { name: string; status: string }
    | undefined;
  if (!org) throw new Error("Organisation not found");
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO org_deletions (id, org_id, org_name, status, prev_status, requested_by, requested_kind, reason, requested_at, purge_after)
     VALUES (?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    orgId,
    org.name,
    by.kind !== "plan_ended" && org.status === "suspended" ? "active" : org.status || "active",
    by.email,
    by.kind,
    (by.reason || "").slice(0, 500),
    now.toISOString(),
    new Date(now.getTime() + ORG_DELETE_GRACE_DAYS * 86400000).toISOString()
  );
  if (by.kind !== "plan_ended") db.prepare("UPDATE organisations SET status = 'suspended' WHERE id = ?").run(orgId);
  return db.prepare("SELECT * FROM org_deletions WHERE id = ?").get(id) as OrgDeletionRow;
}

export function cancelOrgDeletion(db: DatabaseSync, orgId: string, reason?: string): OrgDeletionRow | null {
  const row = getScheduledOrgDeletion(db, orgId);
  if (!row) return null;
  db.prepare("UPDATE org_deletions SET status = 'cancelled', completed_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
  if (reason) db.prepare("UPDATE org_deletions SET reason = ? WHERE id = ?").run(reason, row.id);
  if (row.requested_kind !== "plan_ended") {
    db.prepare("UPDATE organisations SET status = ? WHERE id = ?").run(row.prev_status || "active", orgId);
  }
  return row;
}

/** Remove everything the organisation owns. Domains are also removed from Mailgun. */
export async function purgeOrgData(
  db: DatabaseSync,
  orgId: string,
  removeFromMailgun: (domain: string) => Promise<void> = async () => {}
): Promise<{ users: number; domains: number }> {
  if (!canDeleteOrg(orgId)) throw new Error("This organisation can't be deleted");
  const users = db.prepare("SELECT id FROM users WHERE org_id = ?").all(orgId) as Array<{ id: string }>;
  for (const u of users) await purgeUserData(db, u.id, { retire: false });

  const domains = db.prepare("SELECT name FROM domains WHERE org_id = ?").all(orgId) as Array<{ name: string }>;
  for (const d of domains) {
    try {
      await removeFromMailgun(d.name);
    } catch (err) {
      console.warn("[org-delete] Mailgun removal failed for", d.name, err instanceof Error ? err.message : err);
    }
  }
  for (const table of tablesWithColumn(db, "org_id")) {
    if (KEEP_TABLES.has(table) || table === "organisations" || table === "domains") continue;
    try {
      db.prepare(`DELETE FROM ${table} WHERE org_id = ?`).run(orgId);
    } catch (err) {
      console.warn(`[org-delete] ${table}:`, err instanceof Error ? err.message : err);
    }
  }
  db.prepare("DELETE FROM domains WHERE org_id = ?").run(orgId);
  db.prepare("DELETE FROM organisations WHERE id = ?").run(orgId);
  return { users: users.length, domains: domains.length };
}

/** Worker job: purge organisations whose 30 days are over. */
export async function purgeDueOrgDeletions(
  db: DatabaseSync,
  now = new Date(),
  removeFromMailgun?: (domain: string) => Promise<void>,
  /** Last look at an ended plan, just before its data goes (plan-ended.ts). */
  mayErasePlanEnded: (db: DatabaseSync, row: OrgDeletionRow, now: Date) => boolean = () => false
): Promise<{ purged: number }> {
  ensureOrgDeletionTable(db);
  const due = db
    .prepare("SELECT * FROM org_deletions WHERE status = 'scheduled' AND purge_after <= ? ORDER BY purge_after LIMIT 50")
    .all(now.toISOString()) as OrgDeletionRow[];
  let purged = 0;
  for (const row of due) {
    try {
      if (isOrgUnderLegalHold(db, row.org_id)) continue;
      if (row.requested_kind === "plan_ended" && !mayErasePlanEnded(db, row, now)) continue;
      await purgeOrgData(db, row.org_id, removeFromMailgun);
      db.prepare("UPDATE org_deletions SET status = 'purged', completed_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
      purged++;
    } catch (err) {
      console.error("[org-delete] purge failed for", row.org_id, err);
    }
  }
  return { purged };
}

/** Emails every owner (and the billing contact) about the scheduled deletion. */
export function orgDeletionRecipients(db: DatabaseSync, orgId: string): string[] {
  const owners = db
    .prepare("SELECT email FROM users WHERE org_id = ? AND role = 'owner' AND status = 'active'")
    .all(orgId) as Array<{ email: string }>;
  const set = new Set(owners.map((o) => o.email.toLowerCase()));
  try {
    const c = db.prepare("SELECT contact_email FROM org_contacts WHERE org_id = ?").get(orgId) as
      | { contact_email?: string }
      | undefined;
    if (c?.contact_email) set.add(c.contact_email.toLowerCase());
  } catch {
    /* table may not exist yet */
  }
  return [...set];
}
