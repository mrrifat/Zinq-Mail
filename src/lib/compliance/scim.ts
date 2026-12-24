import { removeMailbox } from "../account/remove-mailbox";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { DatabaseSync } from "node:sqlite";
import { recordAuditEvent } from "../../../ee/src/audit";
import { createDefaultLabelsForUser } from "../db";

export interface ScimUserPayload {
  userName?: string;
  externalId?: string;
  active?: boolean;
  displayName?: string;
  name?: {
    formatted?: string;
    givenName?: string;
    familyName?: string;
  };
  emails?: Array<{ value: string; primary?: boolean }>;
  Operations?: Array<{
    op: string;
    path?: string;
    value?: unknown;
  }>;
}

export function hashScimToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function createScimToken(
  db: DatabaseSync,
  orgId: string,
  name = "Directory Sync"
): { id: string; token: string } {
  const id = crypto.randomUUID();
  const token = `zinq_scim_${crypto.randomBytes(24).toString("hex")}`;
  db.prepare(
    `INSERT INTO scim_tokens (id, org_id, name, token_hash)
     VALUES (?, ?, ?, ?)`
  ).run(id, orgId, name, hashScimToken(token));

  recordAuditEvent(db, {
    orgId,
    action: "scim.token.created",
    target: id,
    metadata: { name },
  });

  return { id, token };
}

export function verifyScimBearer(
  db: DatabaseSync,
  authHeader: string | null
): { orgId: string; tokenId: string } | null {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const raw = authHeader.slice(7).trim();
  if (!raw) return null;
  const hash = hashScimToken(raw);
  const row = db
    .prepare(
      `SELECT id, org_id FROM scim_tokens
       WHERE token_hash = ? AND revoked_at IS NULL`
    )
    .get(hash) as { id: string; org_id: string } | undefined;
  if (!row) return null;

  db.prepare(
    "UPDATE scim_tokens SET last_used_at = datetime('now') WHERE id = ?"
  ).run(row.id);

  return { orgId: row.org_id, tokenId: row.id };
}

export function toScimUserResource(row: {
  id: string;
  email: string;
  name: string;
  status: string;
  scim_external_id?: string;
  created_at?: string;
}) {
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: row.id,
    externalId: row.scim_external_id || undefined,
    userName: row.email,
    displayName: row.name,
    active: row.status !== "suspended",
    emails: [{ value: row.email, primary: true }],
    meta: {
      resourceType: "User",
      created: row.created_at,
    },
  };
}

export function scimListUsers(
  db: DatabaseSync,
  orgId: string,
  filterEmail?: string
) {
  const rows = filterEmail
    ? (db
        .prepare(
          `SELECT id, email, name, status, scim_external_id, created_at
           FROM users WHERE org_id = ? AND email = ?`
        )
        .all(orgId, filterEmail.toLowerCase()) as Array<{
        id: string;
        email: string;
        name: string;
        status: string;
        scim_external_id: string;
        created_at: string;
      }>)
    : (db
        .prepare(
          `SELECT id, email, name, status, scim_external_id, created_at
           FROM users WHERE org_id = ? ORDER BY created_at ASC`
        )
        .all(orgId) as Array<{
        id: string;
        email: string;
        name: string;
        status: string;
        scim_external_id: string;
        created_at: string;
      }>);

  const resources = rows.map(toScimUserResource);
  return {
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: resources.length,
    startIndex: 1,
    itemsPerPage: resources.length,
    Resources: resources,
  };
}

export function scimCreateUser(
  db: DatabaseSync,
  orgId: string,
  payload: ScimUserPayload
) {
  const rawEmail = (
    payload.userName ||
    payload.emails?.[0]?.value ||
    ""
  )
    .trim()
    .toLowerCase();
  if (!rawEmail.includes("@")) {
    throw new Error("SCIM userName or primary email is required");
  }

  const domainName = rawEmail.split("@")[1];
  const domain = db
    .prepare("SELECT id FROM domains WHERE name = ? AND org_id = ?")
    .get(domainName, orgId) as { id: string } | undefined;
  if (!domain) {
    throw new Error(`Domain "${domainName}" does not belong to this organisation`);
  }

  const existing = db
    .prepare(
      "SELECT id, email, name, status, scim_external_id, created_at FROM users WHERE email = ?"
    )
    .get(rawEmail) as
    | {
        id: string;
        email: string;
        name: string;
        status: string;
        scim_external_id: string;
        created_at: string;
      }
    | undefined;
  if (existing) {
    return toScimUserResource(existing);
  }

  const displayName =
    payload.displayName ||
    payload.name?.formatted ||
    [payload.name?.givenName, payload.name?.familyName]
      .filter(Boolean)
      .join(" ") ||
    rawEmail.split("@")[0];

  const org = db
    .prepare("SELECT default_quota_bytes FROM organisations WHERE id = ?")
    .get(orgId) as { default_quota_bytes?: number } | undefined;

  const userId = crypto.randomUUID();
  const randomPasswordHash = bcrypt.hashSync(
    crypto.randomBytes(24).toString("hex"),
    10
  );
  const status = payload.active === false ? "suspended" : "active";

  db.prepare(
    `INSERT INTO users (id, org_id, email, name, password_hash, domain_id, role, status, storage_quota_bytes, scim_external_id)
     VALUES (?, ?, ?, ?, ?, ?, 'user', ?, ?, ?)`
  ).run(
    userId,
    orgId,
    rawEmail,
    displayName,
    randomPasswordHash,
    domain.id,
    status,
    org?.default_quota_bytes || 5 * 1024 * 1024 * 1024,
    payload.externalId || ""
  );
  createDefaultLabelsForUser(db, userId, { orgId });

  recordAuditEvent(db, {
    orgId,
    action: "scim.user.created",
    target: rawEmail,
    metadata: { userId, externalId: payload.externalId || "" },
  });

  const created = db
    .prepare(
      "SELECT id, email, name, status, scim_external_id, created_at FROM users WHERE id = ?"
    )
    .get(userId) as {
    id: string;
    email: string;
    name: string;
    status: string;
    scim_external_id: string;
    created_at: string;
  };
  return toScimUserResource(created);
}

/** Raised when directory sync tries to suspend or remove an owner or admin. */
export class ScimProtectedError extends Error {
  constructor() {
    super("Owners and admins can only be suspended or removed in the admin console.");
  }
}

function isProtectedRole(role: string): boolean {
  return role === "owner" || role === "admin";
}

export function scimUpdateUser(
  db: DatabaseSync,
  orgId: string,
  userId: string,
  payload: ScimUserPayload
) {
  const existing = db
    .prepare(
      "SELECT id, email, name, status, role, scim_external_id, created_at FROM users WHERE id = ? AND org_id = ?"
    )
    .get(userId, orgId) as
    | {
        id: string;
        role: string;
        email: string;
        name: string;
        status: string;
        scim_external_id: string;
        created_at: string;
      }
    | undefined;
  if (!existing) return null;

  let nextActive = existing.status !== "suspended";
  let nextName = existing.name;
  let nextExternalId = existing.scim_external_id;

  if (typeof payload.active === "boolean") nextActive = payload.active;
  if (payload.displayName) nextName = payload.displayName;
  if (payload.externalId !== undefined) nextExternalId = payload.externalId;

  // Handle SCIM PATCH Operations
  if (Array.isArray(payload.Operations)) {
    for (const op of payload.Operations) {
      const pathLower = (op.path || "").toLowerCase();
      if (pathLower === "active" && typeof op.value === "boolean") {
        nextActive = op.value;
      } else if (pathLower === "displayname" && typeof op.value === "string") {
        nextName = op.value;
      } else if (!op.path && typeof op.value === "object" && op.value !== null) {
        const val = op.value as Record<string, unknown>;
        if (typeof val.active === "boolean") nextActive = val.active;
        if (typeof val.displayName === "string") nextName = val.displayName;
      }
    }
  }

  const nextStatus = nextActive ? "active" : "suspended";
  // Directory sync must not lock out the people who run the organisation:
  // owners and admins are suspended or removed in the admin console only,
  // where the owner/admin rules (ROLES.md) are checked.
  if (nextStatus === "suspended" && existing.status !== "suspended" && isProtectedRole(existing.role)) {
    throw new ScimProtectedError();
  }
  db.prepare(
    `UPDATE users SET name = ?, status = ?, scim_external_id = ?
     WHERE id = ? AND org_id = ?`
  ).run(nextName, nextStatus, nextExternalId, userId, orgId);

  if (nextStatus === "suspended") {
    db.prepare(
      "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL"
    ).run(userId);
  }

  recordAuditEvent(db, {
    orgId,
    action: "scim.user.updated",
    target: existing.email,
    metadata: { userId, status: nextStatus },
  });

  const updated = db
    .prepare(
      "SELECT id, email, name, status, scim_external_id, created_at FROM users WHERE id = ?"
    )
    .get(userId) as {
    id: string;
    email: string;
    name: string;
    status: string;
    scim_external_id: string;
    created_at: string;
  };
  return toScimUserResource(updated);
}

export async function scimDeleteUser(
  db: DatabaseSync,
  orgId: string,
  userId: string
): Promise<boolean> {
  const existing = db
    .prepare("SELECT email, role FROM users WHERE id = ? AND org_id = ?")
    .get(userId, orgId) as { email: string; role: string } | undefined;
  if (!existing) return false;
  if (isProtectedRole(existing.role)) throw new ScimProtectedError();

  await removeMailbox(db, userId);
  recordAuditEvent(db, {
    orgId,
    action: "scim.user.deleted",
    target: existing.email,
    metadata: { userId },
  });
  return true;
}

export function scimSyncGroup(
  db: DatabaseSync,
  orgId: string,
  payload: {
    displayName?: string;
    members?: Array<{ value: string; display?: string }>;
  }
) {
  const rawName = (payload.displayName || "").trim().toLowerCase();
  if (!rawName) {
    throw new Error("Group displayName is required");
  }

  const domain = db
    .prepare("SELECT id, name FROM domains WHERE org_id = ? ORDER BY created_at ASC LIMIT 1")
    .get(orgId) as { id: string; name: string } | undefined;
  if (!domain) {
    throw new Error("No domain configured for organisation");
  }

  const address = rawName.includes("@")
    ? rawName
    : `${rawName.replace(/[^a-z0-9._-]/g, "-")}@${domain.name}`;

  // The group address must be on one of this organisation's own domains and
  // must not be anyone's mailbox or another organisation's address, or the
  // group would receive mail meant for someone else.
  if (!/^[a-z0-9._+-]{1,64}@[a-z0-9.-]{1,255}$/.test(address)) {
    throw new Error("Group address is not valid");
  }
  const addressDomain = address.slice(address.lastIndexOf("@") + 1);
  const ownDomain = db
    .prepare("SELECT id FROM domains WHERE lower(name) = ? AND org_id = ?")
    .get(addressDomain, orgId) as { id: string } | undefined;
  if (!ownDomain) {
    throw new Error("Group address must use one of your organisation's domains");
  }
  if (db.prepare("SELECT 1 AS x FROM users WHERE lower(email) = ?").get(address)) {
    throw new Error("That address is already a mailbox");
  }
  if (db.prepare("SELECT 1 AS x FROM aliases WHERE lower(address) = ? AND org_id != ?").get(address, orgId)) {
    throw new Error("That address is already in use");
  }

  const memberIds = (payload.members || []).map((m) => m.value).filter(Boolean);
  const targetEmails: string[] = [];
  for (const idOrEmail of memberIds) {
    if (idOrEmail.includes("@")) {
      targetEmails.push(idOrEmail.toLowerCase());
      continue;
    }
    const u = db
      .prepare("SELECT email FROM users WHERE id = ? AND org_id = ?")
      .get(idOrEmail, orgId) as { email: string } | undefined;
    if (u) targetEmails.push(u.email);
  }

  const existing = db
    .prepare("SELECT id FROM aliases WHERE address = ? AND org_id = ?")
    .get(address, orgId) as { id: string } | undefined;

  const groupId = existing?.id || crypto.randomUUID();
  if (existing) {
    db.prepare("UPDATE aliases SET targets = ? WHERE id = ?").run(
      JSON.stringify(targetEmails),
      groupId
    );
  } else {
    db.prepare(
      `INSERT INTO aliases (id, org_id, domain_id, address, type, targets)
       VALUES (?, ?, ?, ?, 'group', ?)`
    ).run(groupId, orgId, ownDomain.id, address, JSON.stringify(targetEmails));
  }

  recordAuditEvent(db, {
    orgId,
    action: "scim.group.synced",
    target: address,
    metadata: { groupId, memberCount: targetEmails.length },
  });

  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"],
    id: groupId,
    displayName: address,
    members: targetEmails.map((e) => ({ value: e, display: e })),
  };
}
