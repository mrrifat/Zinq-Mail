/* eslint-disable @typescript-eslint/no-require-imports */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-ops-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_JWT_SECRET = "test-secret-ops";

const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const { translateSqlForPostgres } =
  require("../src/lib/storage/postgres-adapter") as typeof import("../src/lib/storage/postgres-adapter");
const {
  enqueueJob,
  registerJobHandler,
  processNextJobs,
  getQueueStats,
  retryDeadJob,
} = require("../src/lib/jobs/worker-queue") as typeof import("../src/lib/jobs/worker-queue");
const {
  addSendingIp,
  selectSendingIpForPlan,
  advanceAllIpWarmups,
} = require("../src/lib/mail/ip-pools") as typeof import("../src/lib/mail/ip-pools");
const { evaluateOrgUsageAlerts } =
  require("../src/lib/cloud/billing-alerts") as typeof import("../src/lib/cloud/billing-alerts");
const {
  openAbuseCaseIfNew,
  scanForAbuseSignals,
  resolveAbuseCase,
} = require("../src/lib/cloud/abuse") as typeof import("../src/lib/cloud/abuse");
const { parseSentryDsn, captureException } =
  require("../src/lib/monitoring/sentry") as typeof import("../src/lib/monitoring/sentry");
const { runUptimeChecks, getPublicStatusSummary } =
  require("../src/lib/monitoring/uptime") as typeof import("../src/lib/monitoring/uptime");

test("Worker queue: enqueue, process, dead-letter, and retry + Postgres SQL compatibility", async () => {
  getDb();

  let handledValue = "";
  registerJobHandler("test_echo", (payload) => {
    handledValue = String(payload.msg || "");
    return { echoed: handledValue };
  });

  enqueueJob("default", "test_echo", { msg: "hello-queue" });
  const res = await processNextJobs(5, "worker-test");
  assert.equal(res.succeeded, 1);
  assert.equal(handledValue, "hello-queue");

  // Dead-letter & retry
  registerJobHandler("always_fail", () => {
    throw new Error("boom");
  });
  const failing = enqueueJob("default", "always_fail", {}, { maxAttempts: 1 });
  const failRes = await processNextJobs(5, "worker-test");
  assert.equal(failRes.failed, 1);

  const stats = getQueueStats();
  assert.ok(stats.counts.dead >= 1);
  assert.equal(retryDeadJob(failing.id), true);

  // Verify Postgres SQL translation on worker_jobs query
  const pgSql = translateSqlForPostgres(
    "SELECT * FROM worker_jobs WHERE status = 'pending' AND run_at <= ? ORDER BY priority DESC LIMIT 1"
  );
  assert.ok(pgSql.includes("$1"));
  assert.ok(pgSql.includes("'pending'"));
});

test("Sending IP pools: separate Free/Paid selection and 28-day warm-up", () => {
  const db = getDb();
  const freeIp = addSendingIp({
    ipAddress: "198.51.100.10",
    pool: "free",
    startWarmup: true,
  });
  const paidIp = addSendingIp({
    ipAddress: "203.0.113.20",
    pool: "paid",
    startWarmup: true,
  });

  const pickedFree = selectSendingIpForPlan("free");
  assert.equal(pickedFree?.ip_address, freeIp.ip_address);

  const pickedPaid = selectSendingIpForPlan("business");
  assert.equal(pickedPaid?.ip_address, paidIp.ip_address);

  // Simulate 10 days elapsed -> Stage 3 (1000/day)
  const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
  db.prepare("UPDATE sending_ips SET warmup_started_at = ? WHERE id = ?").run(
    tenDaysAgo,
    paidIp.id
  );
  const adv = advanceAllIpWarmups();
  assert.ok(adv.advanced >= 1);

  const updated = db
    .prepare("SELECT warmup_stage, daily_limit, status FROM sending_ips WHERE id = ?")
    .get(paidIp.id) as { warmup_stage: number; daily_limit: number; status: string };
  assert.equal(updated.warmup_stage, 3);
  assert.equal(updated.daily_limit, 1000);
  assert.equal(updated.status, "warming");
});

test("Billing alerts & Abuse dashboard: thresholds, scan, and suspension", () => {
  const db = getDb();
  const orgId = crypto.randomUUID();
  const domainRow = db.prepare("SELECT id FROM domains LIMIT 1").get() as { id: string };

  db.prepare(
    `INSERT INTO organisations (id, name, slug, plan_id, pooled_quota_bytes, max_mailboxes)
     VALUES (?, 'Acme Corp', ?, 'team', 1000, 10)`
  ).run(orgId, `acme-${orgId.slice(0, 6)}`);

  const userId = crypto.randomUUID();
  const userEmail = `spammer-${userId.slice(0, 6)}@acme.test`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, storage_used_bytes)
     VALUES (?, ?, 'Spammer', 'hash', ?, ?, 'member', 920)`
  ).run(userId, userEmail, domainRow.id, orgId);

  const alertRes = evaluateOrgUsageAlerts(orgId);
  assert.ok(alertRes.created >= 1);
  assert.ok(alertRes.alerts.some((a) => a.alert_type === "storage_90"));

  // Abuse case creation & suspension
  const opened = openAbuseCaseIfNew({
    orgId,
    userId,
    email: userEmail,
    reason: "Outbound spam spike",
    severity: "high",
  });
  assert.equal(opened.created, true);

  const suspended = resolveAbuseCase(opened.id, "suspend", "super@zinq.local");
  assert.equal(suspended?.status, "suspended");

  const userRow = db
    .prepare("SELECT status FROM users WHERE id = ?")
    .get(userId) as { status: string };
  assert.equal(userRow.status, "suspended");

  const scan = scanForAbuseSignals();
  assert.ok(typeof scan.opened === "number");
});

test("Status page, uptime monitoring, and Sentry error tracking", async () => {
  const checks = runUptimeChecks();
  assert.ok(checks.length >= 4);
  assert.ok(checks.some((c) => c.component === "database" && c.status === "operational"));

  const summary = getPublicStatusSummary();
  assert.equal(summary.overallStatus, "operational");
  assert.ok(summary.components.every((c) => c.uptime24hPct > 0));

  const parsedDsn = parseSentryDsn("https://abc123@o123.ingest.sentry.io/456");
  assert.equal(
    parsedDsn?.endpoint,
    "https://o123.ingest.sentry.io/api/456/envelope/"
  );

  const captured = await captureException(new Error("Test Sentry error"), {
    source: "unit-test",
    level: "error",
  });
  assert.ok(captured.id);
  assert.equal(captured.sentryEventId.length, 32);
});
