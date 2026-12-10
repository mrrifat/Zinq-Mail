/**
 * Mailbox delegation: a user lets another user in the same organisation read
 * their mailbox ("read"), or read it and send as them ("send"). Shared
 * mailboxes have their own member list; this is for a person's own mailbox.
 *
 * The delegate sees the inbox under "Shared with me". Mail sent as the owner
 * is marked "Sent by X on behalf of Y" (message_sender_meta). Owners can
 * remove access at any time, delegates can drop it, and org admins can see
 * and remove every delegation in their organisation.
 *
 * Side table, created lazily (AGENTS.md rule 5).
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";

export type DelegationAccess = "read" | "send";

export interface DelegationRow {
  id: string;
  org_id: string;
  owner_user_id: string;
  delegate_user_id: string;
  access: DelegationAccess;
  created_at: string;
}

export interface DelegationView {
  id: string;
  access: DelegationAccess;
  createdAt: string;
  owner: { id: string; email: string; name: string };
  delegate: { id: string; email: string; name: string };
}

const ensured = new WeakSet<object>();
export function ensureDelegationTable(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS mailbox_delegations (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      delegate_user_id TEXT NOT NULL,
      access TEXT NOT NULL DEFAULT 'read',
      created_at TEXT NOT NULL,
      UNIQUE (owner_user_id, delegate_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_mailbox_delegations_delegate ON mailbox_delegations(delegate_user_id);
    CREATE INDEX IF NOT EXISTS idx_mailbox_delegations_org ON mailbox_delegations(org_id);
  `);
  ensured.add(db);
}

const VIEW_SQL = `SELECT d.id, d.access, d.created_at,
    o.id AS owner_id, o.email AS owner_email, o.name AS owner_name,
    g.id AS delegate_id, g.email AS delegate_email, g.name AS delegate_name
  FROM mailbox_delegations d
  JOIN users o ON o.id = d.owner_user_id
  JOIN users g ON g.id = d.delegate_user_id`;

type ViewRow = {
  id: string;
  access: DelegationAccess;
  created_at: string;
  owner_id: string;
  owner_email: string;
  owner_name: string;
  delegate_id: string;
  delegate_email: string;
  delegate_name: string;
};

function toView(r: ViewRow): DelegationView {
  return {
    id: r.id,
    access: r.access === "send" ? "send" : "read",
    createdAt: r.created_at,
    owner: { id: r.owner_id, email: r.owner_email, name: r.owner_name },
    delegate: { id: r.delegate_id, email: r.delegate_email, name: r.delegate_name },
  };
}

/** People I've given access to my mailbox. */
export function listGrantedBy(db: DatabaseSync, ownerId: string): DelegationView[] {
  ensureDelegationTable(db);
  return (db.prepare(`${VIEW_SQL} WHERE d.owner_user_id = ? ORDER BY g.email`).all(ownerId) as ViewRow[]).map(toView);
}

/** Mailboxes shared with me (only active owners). */
export function listSharedWith(db: DatabaseSync, delegateId: string): DelegationView[] {
  ensureDelegationTable(db);
  return (
    db
      .prepare(`${VIEW_SQL} WHERE d.delegate_user_id = ? AND o.status = 'active' ORDER BY o.email`)
      .all(delegateId) as ViewRow[]
  ).map(toView);
}

/** Every delegation in an organisation (admin view). */
export function listOrgDelegations(db: DatabaseSync, orgId: string): DelegationView[] {
  ensureDelegationTable(db);
  return (db.prepare(`${VIEW_SQL} WHERE d.org_id = ? ORDER BY o.email, g.email`).all(orgId) as ViewRow[]).map(toView);
}

/** The delegation that lets `delegateId` into `ownerId`'s mailbox, if any. */
export function getDelegation(db: DatabaseSync, ownerId: string, delegateId: string): DelegationRow | null {
  if (!ownerId || !delegateId || ownerId === delegateId) return null;
  ensureDelegationTable(db);
  const row = db
    .prepare(
      `SELECT d.* FROM mailbox_delegations d JOIN users o ON o.id = d.owner_user_id
       WHERE d.owner_user_id = ? AND d.delegate_user_id = ? AND o.status = 'active' AND o.org_id = d.org_id`
    )
    .get(ownerId, delegateId) as DelegationRow | undefined;
  return row ?? null;
}

/** True when `delegateId` may send as the owner of `fromEmail`. */
export function canSendAsDelegate(db: DatabaseSync, delegateId: string, fromEmail: string): boolean {
  ensureDelegationTable(db);
  const owner = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(fromEmail.trim().toLowerCase()) as
    | { id: string }
    | undefined;
  if (!owner) return false;
  return getDelegation(db, owner.id, delegateId)?.access === "send";
}

export type GrantResult =
  | { ok: true; delegation: DelegationView; created: boolean }
  | { ok: false; status: number; error: string };

export function grantDelegation(
  db: DatabaseSync,
  owner: { id: string; org_id: string; email: string },
  delegateEmail: string,
  access: DelegationAccess
): GrantResult {
  ensureDelegationTable(db);
  if (!owner.org_id || owner.org_id === FREE_ORG_ID) {
    return { ok: false, status: 403, error: "Mailbox sharing is part of business plans." };
  }
  const target = db
    .prepare("SELECT id, email, org_id, status FROM users WHERE lower(email) = ?")
    .get(delegateEmail.trim().toLowerCase()) as
    | { id: string; email: string; org_id: string; status: string }
    | undefined;
  // Same answer for "no such user" and "another organisation": no probing.
  if (!target || target.org_id !== owner.org_id || target.status !== "active") {
    return { ok: false, status: 404, error: "No one with that address in your organisation." };
  }
  if (target.id === owner.id) {
    return { ok: false, status: 400, error: "That's your own mailbox." };
  }
  const existing = db
    .prepare("SELECT id FROM mailbox_delegations WHERE owner_user_id = ? AND delegate_user_id = ?")
    .get(owner.id, target.id) as { id: string } | undefined;
  if (existing) {
    db.prepare("UPDATE mailbox_delegations SET access = ? WHERE id = ?").run(access, existing.id);
  } else {
    db.prepare(
      `INSERT INTO mailbox_delegations (id, org_id, owner_user_id, delegate_user_id, access, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), owner.org_id, owner.id, target.id, access, new Date().toISOString());
  }
  const view = listGrantedBy(db, owner.id).find((d) => d.delegate.id === target.id)!;
  return { ok: true, delegation: view, created: !existing };
}

/**
 * Remove a delegation. The owner, the delegate, or (with `asAdminOfOrg`) an
 * admin of the same organisation may do it. Returns the removed row.
 */
export function removeDelegation(
  db: DatabaseSync,
  id: string,
  by: { userId: string; asAdminOfOrg?: string }
): DelegationView | null {
  ensureDelegationTable(db);
  const row = db.prepare("SELECT * FROM mailbox_delegations WHERE id = ?").get(id) as DelegationRow | undefined;
  if (!row) return null;
  const allowed =
    row.owner_user_id === by.userId ||
    row.delegate_user_id === by.userId ||
    (by.asAdminOfOrg !== undefined && by.asAdminOfOrg === row.org_id);
  if (!allowed) return null;
  const view = (db.prepare(`${VIEW_SQL} WHERE d.id = ?`).get(id) as ViewRow | undefined) ?? null;
  db.prepare("DELETE FROM mailbox_delegations WHERE id = ?").run(id);
  return view ? toView(view) : null;
}
