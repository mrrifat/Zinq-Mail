import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import { pruneImageCache } from "../mail/image-cache";

/**
 * Housekeeping for tables that only ever grow. Runs a few times a day from
 * the mail service (and the optional worker). Each step is independent: a
 * missing table or a failing delete is logged and the rest still run.
 *
 * Cutoffs are computed here and passed as plain values, so the SQL stays
 * portable between SQLite (tests) and Postgres (production).
 */
const DAY_MS = 24 * 60 * 60 * 1000;

export const RETENTION_DAYS = {
  sessions: 30, // JWTs expire after 14 days; keep revoked/expired rows a while for the sessions list
  autoReplyLog: 30, // only needs to cover the auto-reply "once per sender" window
  sendLog: 400, // daily send counters, kept ~13 months for usage history
  errorEvents: 30,
  webhookDeliveries: 30,
  uptimeChecks: 30,
  // Promised in the Privacy Policy ("How long we keep it"): sign-in and
  // security logs, organisation audit logs and delivery records.
  activityLogs: 90,
} as const;

/** SQLite datetime('now') format: "YYYY-MM-DD HH:MM:SS" (UTC). */
function sqlTimestamp(ms: number): string {
  return new Date(ms).toISOString().replace("T", " ").slice(0, 19);
}

export function runHousekeeping(
  db: DatabaseSync = getDb(),
  now: number = Date.now()
): Record<string, number> {
  const ago = (days: number) => sqlTimestamp(now - days * DAY_MS);
  // These tables hold timestamps in both "YYYY-MM-DD HH:MM:SS" and ISO form,
  // and a space sorts before "T", so each form is compared with its own cutoff.
  const logCutoff = ago(RETENTION_DAYS.activityLogs);
  const logCutoffIso = new Date(now - RETENTION_DAYS.activityLogs * DAY_MS).toISOString();
  const tooOld = "((created_at NOT LIKE '%T%' AND created_at < ?) OR (created_at LIKE '%T%' AND created_at < ?))";
  // An organisation under legal hold keeps its logs until the hold is lifted.
  const notOnHold = "org_id NOT IN (SELECT org_id FROM retention_policies WHERE legal_hold_enabled = 1)";
  const steps: Array<[string, string, Array<string | number>]> = [
    ["rate_limits", "DELETE FROM rate_limits WHERE reset_at < ?", [now]],
    [
      "sessions",
      "DELETE FROM sessions WHERE last_seen_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)",
      [ago(RETENTION_DAYS.sessions), ago(RETENTION_DAYS.sessions)],
    ],
    ["auto_reply_log", "DELETE FROM auto_reply_log WHERE replied_at < ?", [ago(RETENTION_DAYS.autoReplyLog)]],
    [
      "outbound_send_log",
      "DELETE FROM outbound_send_log WHERE sent_date < ?",
      [ago(RETENTION_DAYS.sendLog).slice(0, 10)],
    ],
    ["error_events", "DELETE FROM error_events WHERE created_at < ?", [ago(RETENTION_DAYS.errorEvents)]],
    [
      "webhook_deliveries",
      "DELETE FROM webhook_deliveries WHERE created_at < ?",
      [ago(RETENTION_DAYS.webhookDeliveries)],
    ],
    ["uptime_checks", "DELETE FROM uptime_checks WHERE checked_at < ?", [ago(RETENTION_DAYS.uptimeChecks)]],
    ["security_events", `DELETE FROM security_events WHERE ${tooOld} AND ${notOnHold}`, [logCutoff, logCutoffIso]],
    ["audit_logs", `DELETE FROM audit_logs WHERE ${tooOld} AND ${notOnHold}`, [logCutoff, logCutoffIso]],
    ["forward_queue", "DELETE FROM forward_queue WHERE status IN ('sent', 'failed') AND created_at < ?", [logCutoff]],
    ["mail_events", `DELETE FROM mail_events WHERE ${tooOld}`, [logCutoff, logCutoffIso]],
    ["forwarding_verifications", "DELETE FROM forwarding_verifications WHERE expires_at < ?", [now]],
  ];

  const removed: Record<string, number> = {};
  for (const [table, sql, params] of steps) {
    try {
      removed[table] = Number(db.prepare(sql).run(...params).changes || 0);
    } catch (err) {
      // Table may not exist yet on this install (lazily created tables).
      const msg = err instanceof Error ? err.message : String(err);
      if (!/no such table|does not exist/i.test(msg)) {
        console.error(`[Zinq Housekeeping] ${table} cleanup failed:`, msg);
      }
    }
  }
  return removed;
}

const globalHousekeeping = globalThis as unknown as { __zinqHousekeeping?: NodeJS.Timeout };

/** Runs housekeeping shortly after start, then every 6 hours. */
export function startHousekeeping(intervalMs = 6 * 60 * 60 * 1000): void {
  if (globalHousekeeping.__zinqHousekeeping) return;
  const run = () => {
    try {
      const removed = runHousekeeping();
      const total = Object.values(removed).reduce((a, b) => a + b, 0);
      if (total > 0) console.log("[Zinq Housekeeping] removed old rows:", removed);
    } catch (err) {
      console.error("[Zinq Housekeeping] run failed:", err);
    }
    // Saved email images expire after 30 days.
    void pruneImageCache(getDb())
      .then((n) => {
        if (n > 0) console.log(`[Zinq Housekeeping] removed ${n} saved email images`);
      })
      .catch((err) => console.error("[Zinq Housekeeping] image cache cleanup failed:", err));
  };
  setTimeout(run, 5 * 60 * 1000).unref();
  globalHousekeeping.__zinqHousekeeping = setInterval(run, intervalMs);
  globalHousekeeping.__zinqHousekeeping.unref();
}
