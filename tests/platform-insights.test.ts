import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-insights-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");

import { getDb } from "../src/lib/db";
import { getOnboardingQueue, getSecurityOverview } from "../src/lib/superadmin/insights";
import { logSecurityEvent } from "../src/lib/security/events";

const DAY = 86_400_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

function setup() {
  const db = getDb();
  const org = (id: string, name: string, age: number) =>
    db
      .prepare(`INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status, created_at) VALUES (?, ?, ?, 'team', 'trialing', ?)`)
      .run(id, name, id, iso(age));
  org("o-none", "No Domain Co", 5 * DAY);
  org("o-unver", "Unverified Co", 1 * DAY);
  org("o-solo", "Solo Co", 10 * DAY);
  org("o-done", "Done Co", 20 * DAY);
  const dom = (id: string, name: string, orgId: string, verified: number) =>
    db
      .prepare(`INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES (?, ?, 'zinq', '', '', ?, ?)`)
      .run(id, name, verified, orgId);
  dom("d-unver", "unver.test", "o-unver", 0);
  dom("d-solo", "solo.test", "o-solo", 1);
  dom("d-done", "done.test", "o-done", 1);
  dom("d-none", "placeholder.test", "o-none", 1); // users need a domain row
  const user = (id: string, email: string, d: string, orgId: string, role: string, totp = 0) =>
    db
      .prepare(`INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status, totp_enabled) VALUES (?, ?, 'T', 'x', ?, ?, ?, 'active', ?)`)
      .run(id, email, d, orgId, role, totp);
  user("u-unver", "boss@unver.test", "d-unver", "o-unver", "owner");
  user("u-solo", "boss@solo.test", "d-solo", "o-solo", "owner", 1);
  user("u-done1", "boss@done.test", "d-done", "o-done", "owner", 1);
  user("u-done2", "amy@done.test", "d-done", "o-done", "admin");
  db.prepare("DELETE FROM domains WHERE id = 'd-none'").run();
  db.prepare("INSERT OR IGNORE INTO outbound_send_log (user_id, sent_date, count) VALUES ('u-done1', ?, 5)").run(new Date().toISOString().slice(0, 10));
  return db;
}

test("onboarding queue names the step each organisation is stuck on", () => {
  const db = setup();
  const rows = getOnboardingQueue(db);
  const by = (id: string) => rows.find((r) => r.orgId === id);
  assert.equal(by("o-none")?.step, "add_domain");
  assert.equal(by("o-none")?.stalled, true);
  assert.equal(by("o-unver")?.step, "verify_domain");
  assert.deepEqual(by("o-unver")?.pendingDomains, ["unver.test"]);
  assert.equal(by("o-unver")?.stalled, false);
  assert.equal(by("o-unver")?.ownerEmail, "boss@unver.test");
  assert.equal(by("o-solo")?.step, "add_mailboxes");
  assert.equal(by("o-done"), undefined);
  assert.equal(rows[0].stalled, true); // stuck ones first
});

test("security overview spots password guessing and admins without 2FA", () => {
  const db = setup();
  for (const [email, uid] of [
    ["boss@unver.test", "u-unver"],
    ["boss@solo.test", "u-solo"],
    ["amy@done.test", "u-done2"],
  ]) {
    logSecurityEvent(db, { orgId: "o-x", userId: uid, actorEmail: email, type: "login.failed", ip: "203.0.113.9" });
  }
  logSecurityEvent(db, { orgId: "o-solo", userId: "u-solo", actorEmail: "boss@solo.test", type: "login.failed", ip: "198.51.100.1" });
  logSecurityEvent(db, { orgId: "o-solo", userId: "u-solo", actorEmail: "boss@solo.test", type: "login.success", ip: "198.51.100.1" });

  const s = getSecurityOverview(db, 24);
  assert.equal(s.totalFailures, 4);
  assert.equal(s.byAddress[0].ip, "203.0.113.9");
  assert.equal(s.byAddress[0].accounts, 3);
  const solo = s.byAccount.find((a) => a.email === "boss@solo.test");
  assert.equal(solo?.failures, 2);
  assert.equal(solo?.addresses, 2);
  assert.equal(solo?.succeededSince, true);
  assert.equal(s.byAccount.find((a) => a.email === "amy@done.test")?.succeededSince, false);
  const no2fa = s.adminsWithout2fa.map((a) => a.email);
  assert.ok(no2fa.includes("boss@unver.test"));
  assert.ok(no2fa.includes("amy@done.test"));
  assert.ok(!no2fa.includes("boss@solo.test"));
});

test("org sign-in risks stay inside the organisation; mailbox CSV is safe for spreadsheets", async () => {
  const db = setup();
  const { getOrgSignInRisks } = await import("../src/lib/security/sign-in-risks");
  const { mailboxesToCsv, csvCell } = await import("../src/lib/admin/mailbox-csv");
  logSecurityEvent(db, { orgId: "o-done", userId: "u-done2", actorEmail: "amy@done.test", type: "login.failed", ip: "192.0.2.1" });
  logSecurityEvent(db, { orgId: "o-done", userId: "u-done2", actorEmail: "amy@done.test", type: "login.failed", ip: "192.0.2.2" });
  const risks = getOrgSignInRisks(db, "o-done");
  assert.deepEqual(risks.map((r) => [r.email, r.failures, r.addresses]), [["amy@done.test", 2, 2]]);
  assert.equal(getOrgSignInRisks(db, "o-unver").some((r) => r.email === "amy@done.test"), false);

  assert.equal(csvCell("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
  assert.equal(csvCell('a "b", c'), `"a ""b"", c"`);
  const csv = mailboxesToCsv([
    { email: "amy@done.test", name: "Amy", role: "admin", status: "active", storage_quota_bytes: 5 * 1024 ** 3, storage_used_bytes: 10 * 1024 ** 2, totp_enabled: 1 },
  ]);
  const lines = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[1], "amy@done.test,Amy,admin,active,10,5120,Yes,,,");
});
