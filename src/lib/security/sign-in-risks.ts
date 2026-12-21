import type { DatabaseSync } from "node:sqlite";
import { ensureSecurityEventsTable } from "./events";

export interface SignInRisk {
  email: string;
  failures: number;
  addresses: number;
  lastAt: string;
  /** A sign-in worked at or after the last failure. */
  succeededSince: boolean;
}

/**
 * Mailboxes in one organisation with failed sign-ins in the last `days`
 * days, most failures first. Scoped by org_id.
 */
export function getOrgSignInRisks(db: DatabaseSync, orgId: string, days = 7, now = Date.now()): SignInRisk[] {
  ensureSecurityEventsTable(db);
  const since = new Date(now - days * 86_400_000).toISOString();
  const rows = db
    .prepare(
      `SELECT e.user_id, e.actor_email, e.ip, e.created_at FROM security_events e
       WHERE e.org_id = ? AND e.type = 'login.failed' AND e.created_at >= ? ORDER BY e.created_at DESC LIMIT 2000`
    )
    .all(orgId, since) as Array<{ user_id: string | null; actor_email: string; ip: string; created_at: string }>;
  const by = new Map<string, { userId: string | null; failures: number; ips: Set<string>; lastAt: string }>();
  for (const r of rows) {
    const email = (r.actor_email || "").toLowerCase();
    const a = by.get(email) || { userId: r.user_id, failures: 0, ips: new Set<string>(), lastAt: r.created_at };
    a.failures++;
    if (r.ip) a.ips.add(r.ip);
    if (r.created_at > a.lastAt) a.lastAt = r.created_at;
    by.set(email, a);
  }
  const ok = db.prepare(
    "SELECT 1 FROM security_events WHERE org_id = ? AND user_id = ? AND type IN ('login.success', 'login.passkey') AND created_at >= ? LIMIT 1"
  );
  return [...by.entries()]
    .map(([email, a]) => ({
      email,
      failures: a.failures,
      addresses: a.ips.size,
      lastAt: a.lastAt,
      succeededSince: Boolean(a.userId && ok.get(orgId, a.userId, a.lastAt)),
    }))
    .sort((a, b) => b.failures - a.failures || b.lastAt.localeCompare(a.lastAt))
    .slice(0, 50);
}
