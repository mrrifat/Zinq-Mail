import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb, getDatabaseDriver } from "../db";

export type ComponentStatus = "operational" | "degraded" | "down";

export interface UptimeCheckResult {
  component: string;
  status: ComponentStatus;
  latencyMs: number;
  detail: string;
  checkedAt: string;
}

export function runUptimeChecks(): UptimeCheckResult[] {
  const db = getDb();
  const now = new Date().toISOString();
  const results: UptimeCheckResult[] = [];

  // 1. Database check
  const dbStart = Date.now();
  try {
    db.prepare("SELECT 1").get();
    results.push({
      component: "database",
      status: "operational",
      latencyMs: Date.now() - dbStart,
      detail: `Driver: ${getDatabaseDriver()}`,
      checkedAt: now,
    });
  } catch (err) {
    results.push({
      component: "database",
      status: "down",
      latencyMs: Date.now() - dbStart,
      detail: err instanceof Error ? err.message : "DB error",
      checkedAt: now,
    });
  }

  // 2. Storage check
  const stStart = Date.now();
  try {
    const mailDir =
      process.env.ZINQ_MAIL_DIR || path.join(process.cwd(), "data", "mail");
    fs.mkdirSync(mailDir, { recursive: true });
    fs.accessSync(mailDir, fs.constants.W_OK);
    results.push({
      component: "storage",
      status: "operational",
      latencyMs: Date.now() - stStart,
      detail: "Blob storage writable",
      checkedAt: now,
    });
  } catch (err) {
    results.push({
      component: "storage",
      status: "down",
      latencyMs: Date.now() - stStart,
      detail: err instanceof Error ? err.message : "Storage error",
      checkedAt: now,
    });
  }

  // 3. Worker Queue check
  const wqStart = Date.now();
  try {
    const dead = (
      db
        .prepare("SELECT COUNT(*) as c FROM worker_jobs WHERE status = 'dead'")
        .get() as { c: number }
    ).c;
    results.push({
      component: "worker_queue",
      status: dead > 25 ? "degraded" : "operational",
      latencyMs: Date.now() - wqStart,
      detail: `${dead} dead job(s)`,
      checkedAt: now,
    });
  } catch {
    results.push({
      component: "worker_queue",
      status: "degraded",
      latencyMs: Date.now() - wqStart,
      detail: "Queue unavailable",
      checkedAt: now,
    });
  }

  // 4. Outbound Mail Queue check
  const obStart = Date.now();
  try {
    const pending = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM outbound_queue WHERE status = 'pending'"
        )
        .get() as { c: number }
    ).c;
    results.push({
      component: "outbound_mail",
      status: pending > 500 ? "degraded" : "operational",
      latencyMs: Date.now() - obStart,
      detail: `${pending} queued`,
      checkedAt: now,
    });
  } catch {
    results.push({
      component: "outbound_mail",
      status: "degraded",
      latencyMs: Date.now() - obStart,
      detail: "Outbound queue unavailable",
      checkedAt: now,
    });
  }

  const insertStmt = db.prepare(
    `INSERT INTO uptime_checks (id, component, status, latency_ms, detail, checked_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const r of results) {
    insertStmt.run(
      crypto.randomUUID(),
      r.component,
      r.status,
      r.latencyMs,
      r.detail,
      r.checkedAt
    );
  }

  return results;
}

export function getPublicStatusSummary(): {
  overallStatus: ComponentStatus;
  components: Array<
    UptimeCheckResult & {
      uptime24hPct: number;
    }
  >;
  checkedAt: string;
} {
  const latest = runUptimeChecks();
  const db = getDb();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  const components = latest.map((item) => {
    const stats = db
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN status = 'operational' THEN 1 ELSE 0 END) as ok_count
         FROM uptime_checks
         WHERE component = ? AND checked_at >= ?`
      )
      .get(item.component, since) as { total: number; ok_count: number };

    const total = Number(stats?.total || 0);
    const okCount = Number(stats?.ok_count || 0);
    const uptime24hPct =
      total > 0 ? Math.round((okCount / total) * 10000) / 100 : 100;

    // Public page: say how each part is doing, never raw errors, queue sizes or what we run on.
    return {
      ...item,
      detail:
        item.status === "operational" ? "Working normally" : item.status === "degraded" ? "Slower than usual" : "Not available right now",
      uptime24hPct,
    };
  });

  let overallStatus: ComponentStatus = "operational";
  if (components.some((c) => c.status === "down")) {
    overallStatus = "down";
  } else if (components.some((c) => c.status === "degraded")) {
    overallStatus = "degraded";
  }

  return {
    overallStatus,
    components,
    checkedAt: new Date().toISOString(),
  };
}
