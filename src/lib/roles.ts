/**
 * Organization roles: the one place that says who may change whom.
 * Plain-language version: ROLES.md at the repo root.
 *
 *   owner  - runs the organization: everything, including billing and
 *            making or removing other owners and admins.
 *   admin  - runs mailboxes, domains and settings; manages members only.
 *   member - uses their own mailbox.
 *
 * Free and personal users live in the shared Zinq Free organization and are
 * always members there, whatever their row says.
 */
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "./free/constants";

export type OrgRole = "owner" | "admin" | "member";

const RANK: Record<OrgRole, number> = { member: 0, admin: 1, owner: 2 };

export function normalizeRole(role: string | null | undefined): OrgRole {
  return role === "owner" || role === "admin" ? role : "member";
}

/** The role that actually counts, after the Zinq Free rule. */
export function effectiveRole(orgId: string | null | undefined, role: string): OrgRole {
  if (orgId === FREE_ORG_ID) return "member";
  return normalizeRole(role);
}

/** Owners may hand out any role; admins only "member". */
export function canGrantRole(actorRole: string, newRole: string): boolean {
  const actor = normalizeRole(actorRole);
  const wanted = normalizeRole(newRole);
  if (actor === "owner") return true;
  if (actor === "admin") return wanted === "member";
  return false;
}

/** Owners manage everyone; admins manage members only (and themselves for non-role things). */
export function canManageUser(actorRole: string, targetRole: string): boolean {
  const actor = normalizeRole(actorRole);
  const target = normalizeRole(targetRole);
  if (actor === "owner") return true;
  if (actor === "admin") return RANK[target] < RANK.admin;
  return false;
}

/** Billing changes (buy, switch, cancel, card) are for owners only. */
export function canManageBilling(role: string): boolean {
  return normalizeRole(role) === "owner";
}

export function countActiveOwners(db: DatabaseSync, orgId: string): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n FROM users WHERE org_id = ? AND role = 'owner' AND status = 'active'"
    )
    .get(orgId) as { n: number | string } | undefined;
  return Number(row?.n ?? 0);
}

interface Actor {
  id: string;
  role: string;
  org_id: string;
}
interface Target {
  id: string;
  role: string;
  org_id: string;
  status?: string;
}

/**
 * Checks one change an actor wants to make to a user in their organization.
 * Returns an error message, or null when it is allowed.
 */
export function checkUserChange(
  db: DatabaseSync,
  actor: Actor,
  target: Target,
  change: { role?: string; suspend?: boolean; remove?: boolean }
): string | null {
  if (target.org_id !== actor.org_id) return "User not found";
  if (actor.org_id === FREE_ORG_ID) return "Forbidden";
  const isSelf = target.id === actor.id;

  if (change.role !== undefined && normalizeRole(change.role) !== normalizeRole(target.role)) {
    if (isSelf) return "You cannot change your own role";
    if (!canManageUser(actor.role, target.role) || !canGrantRole(actor.role, change.role)) {
      return "Only an owner can make or change owners and admins";
    }
  } else if (!isSelf && !canManageUser(actor.role, target.role)) {
    return "Only an owner can change owners and admins";
  }

  if (change.suspend && isSelf) return "You cannot suspend yourself";
  if (change.remove && isSelf) return "You cannot delete your own account";

  const losesOwner =
    normalizeRole(target.role) === "owner" &&
    (change.suspend ||
      change.remove ||
      (change.role !== undefined && normalizeRole(change.role) !== "owner"));
  if (losesOwner && countActiveOwners(db, target.org_id) <= 1) {
    return "An organization needs at least one owner. Make someone else owner first.";
  }
  return null;
}
