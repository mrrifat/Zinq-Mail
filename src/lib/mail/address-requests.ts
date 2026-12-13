/**
 * Address requests: a member of an organisation asks for an extra address
 * (ROLES.md: members "ask admin" for aliases); an owner or admin approves or
 * declines. Approving creates a plain alias that delivers to the requester.
 *
 * Every query is scoped by org_id (AGENTS.md rule 3). Free and personal users
 * live in the shared Zinq Free organisation and can't use this.
 */
import crypto from "node:crypto";
import type { getDb } from "@/lib/db";
import { FREE_ORG_ID } from "@/lib/free/constants";

type Db = ReturnType<typeof getDb>;
const readyDbs = new WeakSet<object>();

export const MAX_PENDING_PER_USER = 3;
const LOCAL_PART = /^[a-z0-9._-]{1,64}$/;

export interface AddressRequest {
  id: string;
  org_id: string;
  user_id: string;
  user_email: string;
  domain_id: string;
  address: string;
  reason: string;
  status: "pending" | "approved" | "declined";
  decided_by: string;
  decided_at: string;
  created_at: string;
}

const COLS = "id, org_id, user_id, user_email, domain_id, address, reason, status, decided_by, decided_at, created_at";

function ensureTable(db: Db) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS address_requests (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_email TEXT NOT NULL,
      domain_id TEXT NOT NULL,
      address TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      decided_by TEXT NOT NULL DEFAULT '',
      decided_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`
  ).run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_address_requests_org ON address_requests(org_id, status)").run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_address_requests_user ON address_requests(user_id)").run();
  readyDbs.add(db);
}

function addressTaken(db: Db, address: string): boolean {
  return Boolean(
    db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(address) ||
      db.prepare("SELECT id FROM aliases WHERE lower(address) = ?").get(address)
  );
}

export function canRequestAddress(orgId: string | null | undefined): boolean {
  return Boolean(orgId) && orgId !== FREE_ORG_ID;
}

export function listOrgDomains(db: Db, orgId: string): { id: string; name: string }[] {
  return db.prepare("SELECT id, name FROM domains WHERE org_id = ? ORDER BY name ASC").all(orgId) as unknown as {
    id: string;
    name: string;
  }[];
}

export function listRequestsForUser(db: Db, userId: string): AddressRequest[] {
  ensureTable(db);
  return db
    .prepare(`SELECT ${COLS} FROM address_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`)
    .all(userId) as unknown as AddressRequest[];
}

export function listRequestsForOrg(db: Db, orgId: string): AddressRequest[] {
  ensureTable(db);
  return db
    .prepare(`SELECT ${COLS} FROM address_requests WHERE org_id = ? ORDER BY created_at DESC LIMIT 100`)
    .all(orgId) as unknown as AddressRequest[];
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

export function createAddressRequest(
  db: Db,
  user: { id: string; email: string; org_id: string },
  input: { localPart: string; domainId: string; reason?: string }
): Result<AddressRequest> {
  ensureTable(db);
  if (!canRequestAddress(user.org_id)) {
    return { ok: false, error: "Address requests are for organisation mailboxes", status: 403 };
  }
  const local = input.localPart.trim().toLowerCase();
  if (!LOCAL_PART.test(local)) {
    return { ok: false, error: "Use letters, numbers, dots, dashes or underscores", status: 400 };
  }
  const domain = db.prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?").get(input.domainId, user.org_id) as
    | { id: string; name: string }
    | undefined;
  if (!domain) return { ok: false, error: "Domain not found", status: 404 };

  const address = `${local}@${domain.name}`;
  if (addressTaken(db, address)) return { ok: false, error: `${address} is already in use`, status: 409 };

  const samePending = db
    .prepare("SELECT id FROM address_requests WHERE org_id = ? AND address = ? AND status = 'pending'")
    .get(user.org_id, address);
  if (samePending) return { ok: false, error: `${address} has already been requested`, status: 409 };

  const pending = db
    .prepare("SELECT COUNT(*) AS n FROM address_requests WHERE user_id = ? AND status = 'pending'")
    .get(user.id) as { n: number | string } | undefined;
  if (Number(pending?.n ?? 0) >= MAX_PENDING_PER_USER) {
    return { ok: false, error: `You already have ${MAX_PENDING_PER_USER} requests waiting for your admin`, status: 429 };
  }

  const row: AddressRequest = {
    id: crypto.randomUUID(),
    org_id: user.org_id,
    user_id: user.id,
    user_email: user.email.toLowerCase(),
    domain_id: domain.id,
    address,
    reason: (input.reason || "").trim().slice(0, 300),
    status: "pending",
    decided_by: "",
    decided_at: "",
    created_at: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO address_requests (id, org_id, user_id, user_email, domain_id, address, reason, status, decided_by, decided_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', '', '', ?)`
  ).run(row.id, row.org_id, row.user_id, row.user_email, row.domain_id, row.address, row.reason, row.created_at);
  return { ok: true, value: row };
}

/** The requester withdraws a request that is still waiting. */
export function cancelAddressRequest(db: Db, userId: string, id: string): boolean {
  ensureTable(db);
  const row = db.prepare("SELECT id FROM address_requests WHERE id = ? AND user_id = ? AND status = 'pending'").get(id, userId);
  if (!row) return false;
  db.prepare("DELETE FROM address_requests WHERE id = ? AND user_id = ?").run(id, userId);
  return true;
}

/**
 * An owner or admin decides a request in their own organisation. The caller
 * has already checked the actor's role. Approving re-checks that the address
 * is still free and that the requester still has an active mailbox here.
 */
export function decideAddressRequest(
  db: Db,
  actor: { email: string; org_id: string },
  id: string,
  approve: boolean
): Result<AddressRequest> {
  ensureTable(db);
  const row = db.prepare(`SELECT ${COLS} FROM address_requests WHERE id = ? AND org_id = ?`).get(id, actor.org_id) as
    | AddressRequest
    | undefined;
  if (!row) return { ok: false, error: "Request not found", status: 404 };
  if (row.status !== "pending") return { ok: false, error: "This request was already decided", status: 409 };

  if (approve) {
    const requester = db
      .prepare("SELECT id, email, status FROM users WHERE id = ? AND org_id = ?")
      .get(row.user_id, actor.org_id) as { id: string; email: string; status?: string } | undefined;
    if (!requester || (requester.status && requester.status !== "active")) {
      return { ok: false, error: "That person no longer has an active mailbox here", status: 409 };
    }
    const domain = db.prepare("SELECT id FROM domains WHERE id = ? AND org_id = ?").get(row.domain_id, actor.org_id);
    if (!domain) return { ok: false, error: "That domain is no longer part of this organisation", status: 409 };
    if (addressTaken(db, row.address)) return { ok: false, error: `${row.address} is already in use`, status: 409 };
    db.prepare("INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES (?, ?, ?, ?, 'alias', ?)").run(
      crypto.randomUUID(),
      actor.org_id,
      row.domain_id,
      row.address,
      JSON.stringify([requester.email.toLowerCase()])
    );
  }

  const status = approve ? "approved" : "declined";
  const decidedAt = new Date().toISOString();
  db.prepare("UPDATE address_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND org_id = ?").run(
    status,
    actor.email.toLowerCase(),
    decidedAt,
    id,
    actor.org_id
  );
  return { ok: true, value: { ...row, status, decided_by: actor.email.toLowerCase(), decided_at: decidedAt } };
}
