import type { DatabaseSync } from "node:sqlite";
import { SHARED_FREE_ORG_ID } from "./org-policy";

/**
 * Organisation password rules: a minimum length and "letters and numbers",
 * set by an owner or admin in Admin > Security. They apply every time a
 * password is set for a mailbox in that organisation (own change, reset link,
 * invite, admin create or reset). Existing passwords keep working until they
 * are next changed. Side table, created lazily; the shared Zinq Free org has
 * no policy.
 */

export const PASSWORD_MIN_FLOOR = 8;
export const PASSWORD_MIN_CEILING = 64;

export interface OrgPasswordPolicy {
  /** 0 = no organisation rule (each form keeps its own built-in minimum). */
  minLength: number;
  requireMixed: boolean;
}

const NONE: OrgPasswordPolicy = { minLength: 0, requireMixed: false };
const readyDbs = new WeakSet<object>();

function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS org_password_policy (
      org_id TEXT PRIMARY KEY,
      min_length INTEGER NOT NULL DEFAULT 0,
      require_mixed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT
    )`
  ).run();
  readyDbs.add(db);
}

export function getOrgPasswordPolicy(db: DatabaseSync, orgId: string | null | undefined): OrgPasswordPolicy {
  if (!orgId || orgId === SHARED_FREE_ORG_ID) return NONE;
  ensureTable(db);
  const row = db.prepare("SELECT min_length, require_mixed FROM org_password_policy WHERE org_id = ?").get(orgId) as
    | { min_length: number | string; require_mixed: number | string }
    | undefined;
  if (!row) return NONE;
  return { minLength: Number(row.min_length) || 0, requireMixed: Number(row.require_mixed) === 1 };
}

/** Clamps what an admin typed into the allowed range. 0 switches the length rule off. */
export function normalizePasswordPolicy(input: { minLength?: number; requireMixed?: boolean }): OrgPasswordPolicy {
  const n = Math.floor(Number(input.minLength) || 0);
  return {
    minLength: n <= 0 ? 0 : Math.min(PASSWORD_MIN_CEILING, Math.max(PASSWORD_MIN_FLOOR, n)),
    requireMixed: Boolean(input.requireMixed),
  };
}

export function saveOrgPasswordPolicy(db: DatabaseSync, orgId: string, policy: OrgPasswordPolicy) {
  ensureTable(db);
  const clean = normalizePasswordPolicy(policy);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO org_password_policy (org_id, min_length, require_mixed, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (org_id) DO UPDATE SET
       min_length = excluded.min_length,
       require_mixed = excluded.require_mixed,
       updated_at = excluded.updated_at`
  ).run(orgId, clean.minLength, clean.requireMixed ? 1 : 0, now);
}

/** An error message when the password breaks the policy, or null when it is fine. */
export function checkPasswordPolicy(password: string, policy: OrgPasswordPolicy): string | null {
  if (policy.minLength > 0 && password.length < policy.minLength) {
    return `Your organisation requires passwords of at least ${policy.minLength} characters.`;
  }
  if (policy.requireMixed && !(/[A-Za-z]/.test(password) && /\d/.test(password))) {
    return "Your organisation requires passwords with both letters and numbers.";
  }
  return null;
}

/** Looks up the organisation's rules and checks one password against them. */
export function orgPasswordError(db: DatabaseSync, orgId: string | null | undefined, password: string): string | null {
  return checkPasswordPolicy(password, getOrgPasswordPolicy(db, orgId));
}
