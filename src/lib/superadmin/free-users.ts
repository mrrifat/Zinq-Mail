/**
 * Superadmin Free mail > Free users: browse, filter and inspect accounts
 * inside the shared Zinq Free organisation (`org-zinq-free`).
 */
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID, RESERVED_ALIAS_TYPE } from "../free/constants";
import { ensurePersonalTable, getIndividualTier, getPersonalPlan } from "../free/personal";
import { ensureDeletionTables, getScheduledDeletion } from "../account/deletion";
import { getUserPreferences } from "../settings/preferences";
import { getPause } from "./sending-health";

export interface FreeUserRow {
  id: string;
  email: string;
  name: string;
  status: string;
  createdAt: string;
  tier: "free" | "personal";
  personalSource: "creem" | "granted" | null;
  personalPeriodEnd: string | null;
  storageUsedBytes: number;
  quotaBytes: number;
  has2fa: boolean;
  hasRecoveryEmail: boolean;
  deletionScheduledFor: string | null;
  sendingPaused: boolean;
  activeSessions: number;
  lastSignIn: string | null;
  aliases: Array<{ address: string; type: string }>;
}

export interface FreeUsersFilter {
  q?: string;
  domain?: string;
  tier?: "all" | "free" | "personal";
  status?: "all" | "active" | "suspended" | "deleting";
  limit?: number;
  offset?: number;
}

export interface FreeUsersStats {
  totalUsers: number;
  personalUsers: number;
  suspendedUsers: number;
  deletingUsers: number;
}

export function getFreeUsersStats(db: DatabaseSync): FreeUsersStats {
  ensurePersonalTable(db);
  ensureDeletionTables(db);
  const totalRow = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE org_id = ?")
    .get(FREE_ORG_ID) as { n: number | string } | undefined;
  const suspRow = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE org_id = ? AND status = 'suspended'")
    .get(FREE_ORG_ID) as { n: number | string } | undefined;
  const delRow = db
    .prepare(
      `SELECT COUNT(*) AS n FROM account_deletions d
       JOIN users u ON u.id = d.user_id
       WHERE u.org_id = ? AND d.status = 'scheduled'`
    )
    .get(FREE_ORG_ID) as { n: number | string } | undefined;

  const personalRows = db
    .prepare(
      `SELECT p.user_id, p.current_period_end
       FROM personal_plans p
       JOIN users u ON u.id = p.user_id
       WHERE u.org_id = ? AND p.status = 'active'`
    )
    .all(FREE_ORG_ID) as Array<{ user_id: string; current_period_end: string | null }>;
  const now = Date.now();
  const personalUsers = personalRows.filter((r) => {
    if (!r.current_period_end) return true;
    const ms = new Date(
      r.current_period_end.includes("T") ? r.current_period_end : `${r.current_period_end.replace(" ", "T")}Z`
    ).getTime();
    return !Number.isFinite(ms) || ms >= now;
  }).length;

  return {
    totalUsers: Number(totalRow?.n || 0),
    personalUsers,
    suspendedUsers: Number(suspRow?.n || 0),
    deletingUsers: Number(delRow?.n || 0),
  };
}

export function listFreeUsers(
  db: DatabaseSync,
  filter: FreeUsersFilter = {}
): { users: FreeUserRow[]; total: number } {
  ensurePersonalTable(db);
  ensureDeletionTables(db);

  const conditions: string[] = ["u.org_id = ?"];
  const params: Array<string | number> = [FREE_ORG_ID];

  const q = (filter.q || "").trim().toLowerCase();
  if (q) {
    const like = `%${q.replace(/[%_]/g, "")}%`;
    conditions.push("(u.id = ? OR lower(u.email) LIKE ? OR lower(u.name) LIKE ?)");
    params.push(q, like, like);
  }

  const dom = (filter.domain || "").trim().toLowerCase();
  if (dom && dom !== "all") {
    conditions.push("lower(u.email) LIKE ?");
    params.push(`%@${dom.replace(/[%_]/g, "")}`);
  }

  if (filter.status === "suspended") {
    conditions.push("u.status = 'suspended'");
  } else if (filter.status === "active") {
    conditions.push("COALESCE(u.status, 'active') = 'active'");
  }

  const where = conditions.join(" AND ");
  const allRows = db
    .prepare(
      `SELECT u.id, u.email, u.name, COALESCE(u.status, 'active') AS status, u.created_at,
              COALESCE(u.totp_enabled, 0) AS totp_enabled,
              COALESCE(u.storage_used_bytes, 0) AS storage_used_bytes,
              COALESCE(u.storage_quota_bytes, 0) AS storage_quota_bytes
       FROM users u
       WHERE ${where}
       ORDER BY u.created_at DESC`
    )
    .all(...params) as Array<{
    id: string;
    email: string;
    name: string;
    status: string;
    created_at: string;
    totp_enabled: number;
    storage_used_bytes: number;
    storage_quota_bytes: number;
  }>;

  const enriched: FreeUserRow[] = [];
  for (const u of allRows) {
    const tier = getIndividualTier(db, { id: u.id, org_id: FREE_ORG_ID }) || "free";
    if (filter.tier === "free" && tier !== "free") continue;
    if (filter.tier === "personal" && tier !== "personal") continue;

    const del = getScheduledDeletion(db, u.id);
    if (filter.status === "deleting" && !del) continue;
    if (filter.status === "active" && del) continue;

    const p = getPersonalPlan(db, u.id);
    const personalSource: "creem" | "granted" | null =
      tier === "personal"
        ? p?.creem_subscription_id || p?.creem_customer_id
          ? "creem"
          : "granted"
        : null;

    const last = db.prepare("SELECT MAX(created_at) AS at FROM sessions WHERE user_id = ?").get(u.id) as
      | { at: string | null }
      | undefined;
    const sess = db
      .prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL")
      .get(u.id) as { n: number | string } | undefined;

    const recovery = (getUserPreferences(db, u.id).recoveryEmail || "").trim();
    const paused = Boolean(getPause(db, { type: "user", id: u.id }));

    const aliasRows = db
      .prepare("SELECT address, type, targets FROM aliases WHERE org_id = ? AND lower(targets) LIKE ?")
      .all(FREE_ORG_ID, `%${u.email.toLowerCase()}%`) as Array<{ address: string; type: string; targets: string }>;
    const aliases = aliasRows
      .filter((a) => {
        try {
          return (JSON.parse(a.targets || "[]") as string[]).some((t) => t.toLowerCase() === u.email.toLowerCase());
        } catch {
          return false;
        }
      })
      .map((a) => ({
        address: a.address.toLowerCase(),
        type: a.type || RESERVED_ALIAS_TYPE,
      }));

    enriched.push({
      id: u.id,
      email: u.email,
      name: u.name,
      status: u.status,
      createdAt: u.created_at,
      tier,
      personalSource,
      personalPeriodEnd: p?.current_period_end ?? null,
      storageUsedBytes: Number(u.storage_used_bytes || 0),
      quotaBytes: Number(u.storage_quota_bytes || 0),
      has2fa: Number(u.totp_enabled) === 1,
      hasRecoveryEmail: Boolean(recovery),
      deletionScheduledFor: del?.purge_after ?? null,
      sendingPaused: paused,
      activeSessions: Number(sess?.n || 0),
      lastSignIn: last?.at ?? null,
      aliases,
    });
  }

  const limit = Math.min(100, Math.max(1, filter.limit ?? 25));
  const offset = Math.max(0, filter.offset ?? 0);
  return {
    users: enriched.slice(offset, offset + limit),
    total: enriched.length,
  };
}
