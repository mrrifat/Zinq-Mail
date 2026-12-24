import type { DatabaseSync } from "node:sqlite";
import { ensureInviteTables } from "../admin/invites";
import { isCloudEdition } from "../edition";
import { FREE_ORG_ID } from "../free/constants";
import type { ZinqPlanDef } from "./plans";

/**
 * Keeps each mailbox's own storage limit in step with the storage its team
 * shares. Only limits are changed here, never mail.
 */

function gb(bytes: number): string {
  return `${Math.round((bytes / 1024 ** 3) * 10) / 10} GB`;
}

/** No limit of a team (mailboxes, waiting invites, the size for new ones) may be above what it shares. */
function capLimits(db: DatabaseSync, orgId: string, pool: number): number {
  ensureInviteTables(db);
  const res = db
    .prepare("UPDATE users SET storage_quota_bytes = ? WHERE org_id = ? AND storage_quota_bytes > ?")
    .run(pool, orgId, pool);
  db.prepare("UPDATE organisations SET default_quota_bytes = ? WHERE id = ? AND default_quota_bytes > ?").run(pool, orgId, pool);
  db.prepare("UPDATE org_invites SET quota_bytes = ? WHERE org_id = ? AND quota_bytes > ? AND accepted_at IS NULL").run(
    pool,
    orgId,
    pool
  );
  return Number(res.changes || 0);
}

/**
 * Sets the storage a team shares. A mailbox that could use all of it (the
 * owner's starts that way) can use all of the new amount too, up or down. A
 * smaller limit chosen by an admin stays, unless it no longer fits.
 */
export function setSharedStorage(db: DatabaseSync, orgId: string, pool: number): void {
  const org = db.prepare("SELECT pooled_quota_bytes FROM organisations WHERE id = ?").get(orgId) as
    | { pooled_quota_bytes: number | string }
    | undefined;
  if (!org) return;
  const before = Number(org.pooled_quota_bytes);
  db.prepare("UPDATE organisations SET pooled_quota_bytes = ? WHERE id = ?").run(pool, orgId);
  // Free and Personal mailboxes share an organisation, but not its storage.
  if (orgId === FREE_ORG_ID || pool <= 0) return;
  if (before > 0 && before !== pool) {
    db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE org_id = ? AND storage_quota_bytes = ?").run(pool, orgId, before);
  }
  capLimits(db, orgId, pool);
}

/** Hourly: corrects limits left above the team's storage by an older plan change. */
export function sweepMailboxLimits(db: DatabaseSync): { corrected: number } {
  if (!isCloudEdition()) return { corrected: 0 };
  const orgs = db
    .prepare(
      `SELECT o.id, o.pooled_quota_bytes AS pool FROM organisations o
       WHERE o.id <> ? AND o.pooled_quota_bytes > 0
         AND (o.default_quota_bytes > o.pooled_quota_bytes
              OR EXISTS (SELECT 1 FROM users u WHERE u.org_id = o.id AND u.storage_quota_bytes > o.pooled_quota_bytes))`
    )
    .all(FREE_ORG_ID) as Array<{ id: string; pool: number | string }>;
  let corrected = 0;
  for (const o of orgs) corrected += capLimits(db, o.id, Number(o.pool));
  return { corrected };
}

/** Why a mailbox in this team can't get this much storage, or null when it can. */
export function mailboxLimitError(db: DatabaseSync, orgId: string, bytes: number): string | null {
  if (!isCloudEdition() || orgId === FREE_ORG_ID) return null;
  const org = db.prepare("SELECT pooled_quota_bytes FROM organisations WHERE id = ?").get(orgId) as
    | { pooled_quota_bytes: number | string }
    | undefined;
  const pool = Number(org?.pooled_quota_bytes || 0);
  if (pool <= 0 || bytes <= pool) return null;
  return `One mailbox can have up to ${gb(pool)}, the storage your whole team shares.`;
}

/**
 * Why a team can't move to a plan because it already uses more than the plan
 * has, or null when it fits. Moving anyway would stop its incoming mail
 * (storage) or leave domains the plan doesn't cover.
 */
export function planTooSmallReason(
  usage: { mailboxCount: number; domainCount: number; pooledUsedBytes: number },
  target: Pick<ZinqPlanDef, "name" | "maxMailboxes" | "maxDomains" | "pooledStorageBytes">,
  extraStorage: number
): string | null {
  if (target.maxMailboxes > 0 && usage.mailboxCount > target.maxMailboxes) {
    return `You have ${usage.mailboxCount} mailboxes; ${target.name} allows ${target.maxMailboxes}. Remove some or pick a bigger plan.`;
  }
  if (target.maxDomains >= 0 && usage.domainCount > target.maxDomains) {
    return `You have ${usage.domainCount} domains; ${target.name} allows ${target.maxDomains}. Remove some or pick a bigger plan.`;
  }
  const space = target.pooledStorageBytes + extraStorage;
  if (usage.pooledUsedBytes > space) {
    return `Your team uses ${gb(usage.pooledUsedBytes)}; ${target.name} has ${gb(space)}. Free up space or pick a bigger plan.`;
  }
  return null;
}
