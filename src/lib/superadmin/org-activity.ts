import type { getDb } from "../db";
import { FREE_ORG_ID } from "../free/constants";
import { ensurePlatformAuditTable } from "../platform-audit";

export interface OrgActivityEntry {
  id: string;
  created_at: string;
  actor_email: string;
  action: string;
  /** The person, address or domain it was done to; empty when it was the organisation itself. */
  target: string;
  /** "staff" for the Zinq platform team, "team" for the organisation's own people. */
  by: "staff" | "team";
}

// Personal or automatic entries, and the staff action already read from the platform audit.
const SKIPPED_TEAM_ACTIONS = ["auth.login", "sso.login", "auth.password_changed", "dlp.triggered", "superadmin.org_updated"];

/** Stored times are either ISO or "YYYY-MM-DD HH:MM:SS" in UTC; both become ISO so they sort together. */
function toIso(value: string): string {
  const d = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

/**
 * The latest changes to one organisation: what the platform team did to it, its
 * people and its abuse cases, and what its own admins changed. Free sign-up
 * controls and free domains belong to the shared Zinq Free organisation.
 */
export function listOrgActivity(db: ReturnType<typeof getDb>, orgId: string, limit = 10): OrgActivityEntry[] {
  ensurePlatformAuditTable(db);
  const n = Math.max(1, Math.min(50, Math.floor(limit)));

  const staff = db
    .prepare(
      `SELECT id, created_at, actor_email, action, target
       FROM platform_audit_log
       WHERE target = ?
          OR target IN (SELECT id FROM users WHERE org_id = ?)
          OR LOWER(target) IN (SELECT LOWER(email) FROM users WHERE org_id = ?)
          OR target IN (SELECT id FROM abuse_cases WHERE org_id = ?)
          OR (action = 'support.resend_invite' AND detail LIKE ?)
          ${orgId === FREE_ORG_ID ? "OR action LIKE 'free.%'" : ""}
       ORDER BY created_at DESC LIMIT ?`
    )
    .all(orgId, orgId, orgId, orgId, `%"orgId":${JSON.stringify(orgId)}%`, n) as unknown as Array<
    Omit<OrgActivityEntry, "by" | "target"> & { target: string | null }
  >;

  const team = db
    .prepare(
      `SELECT id, created_at, actor_email, action, target
       FROM audit_logs
       WHERE org_id = ? AND action NOT IN (${SKIPPED_TEAM_ACTIONS.map(() => "?").join(", ")})
       ORDER BY created_at DESC LIMIT ?`
    )
    .all(orgId, ...SKIPPED_TEAM_ACTIONS, n) as unknown as Array<Omit<OrgActivityEntry, "by">>;

  return [
    ...staff.map((e) => ({ ...e, by: "staff" as const })),
    ...team.map((e) => ({ ...e, by: "team" as const })),
  ]
    .map((e) => ({
      ...e,
      created_at: toIso(e.created_at),
      // Internal ids mean nothing on screen; show only addresses, domains and names.
      target: e.target && /[.@:]/.test(e.target) ? e.target : "",
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, n);
}
