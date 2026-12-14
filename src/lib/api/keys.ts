import { getClientIp } from "../rate-limit";
import { checkOrgIpPolicy } from "../security/org-policy";
import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { getDb } from "../db";

export interface ApiKeyPrincipal {
  keyId: string;
  userId: string;
  orgId: string;
  email: string;
  name: string;
  scopes: string[];
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function createApiKey(
  userId: string,
  orgId: string,
  name: string,
  scopes: string[] = [
    "mail:read",
    "mail:send",
    "contacts:read",
    "contacts:write",
    "calendar:write",
  ]
): { id: string; rawKey: string; prefix: string } {
  const db = getDb();
  const id = crypto.randomUUID();
  const rawKey = `zq_live_${crypto.randomBytes(24).toString("hex")}`;
  const prefix = rawKey.slice(0, 14);
  const keyHash = hashApiKey(rawKey);

  db.prepare(
    `INSERT INTO api_keys (id, user_id, org_id, name, key_prefix, key_hash, scopes_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, orgId, name.trim(), prefix, keyHash, JSON.stringify(scopes));

  return { id, rawKey, prefix };
}

export function authenticateApiKey(
  req: NextRequest,
  requiredScope?: string
): ApiKeyPrincipal | null {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const rawKey = auth.slice(7).trim();
  if (!rawKey.startsWith("zq_live_")) return null;

  const keyHash = hashApiKey(rawKey);
  const db = getDb();
  const row = db
    .prepare(
      `SELECT ak.id, ak.user_id, ak.org_id, ak.scopes_json, ak.revoked_at, u.email, u.name, u.status
       FROM api_keys ak
       JOIN users u ON u.id = ak.user_id
       WHERE ak.key_hash = ?`
    )
    .get(keyHash) as
    | {
        id: string;
        user_id: string;
        org_id: string;
        scopes_json: string;
        revoked_at: string;
        email: string;
        name: string;
        status?: string;
      }
    | undefined;

  if (!row || row.revoked_at || row.status === "suspended") return null;
  // The organisation's approved-networks rule covers keys and connected apps too.
  const owner = db.prepare("SELECT org_id FROM users WHERE id = ?").get(row.user_id) as { org_id: string | null } | undefined;
  if (checkOrgIpPolicy(db, owner?.org_id, getClientIp(req.headers))) return null;

  const scopes = JSON.parse(row.scopes_json || "[]") as string[];
  if (requiredScope && !scopes.includes(requiredScope)) return null;

  db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    row.id
  );

  return {
    keyId: row.id,
    userId: row.user_id,
    orgId: row.org_id,
    email: row.email,
    name: row.name,
    scopes,
  };
}
