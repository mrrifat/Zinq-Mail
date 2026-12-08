import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { canUseCloudFeature } from "../src/lib/cloud/feature-gate";
import { getOrgDeliverabilityReport } from "../src/lib/cloud/deliverability";

const origEdition = process.env.ZINQ_EDITION;

function setupDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE organisations (id TEXT PRIMARY KEY, plan_id TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, org_id TEXT, email TEXT);
    CREATE TABLE domains (
      id TEXT PRIMARY KEY, org_id TEXT, domain TEXT, verified INTEGER,
      spf_ok INTEGER, dkim_ok INTEGER, dmarc_ok INTEGER, mx_ok INTEGER
    );
    CREATE TABLE messages (id TEXT PRIMARY KEY, user_id TEXT, folder TEXT);
    CREATE TABLE outbound_queue (
      id TEXT PRIMARY KEY, sent_message_id TEXT, sender_user_id TEXT,
      from_email TEXT, recipient TEXT, subject TEXT, status TEXT,
      attempts INTEGER, max_attempts INTEGER, last_error TEXT,
      last_smtp_code INTEGER, next_attempt_at TEXT, created_at TEXT
    );
  `);
  db.prepare("INSERT INTO organisations VALUES ('org-a', 'team'), ('org-b', 'team')").run();
  db.prepare("INSERT INTO users VALUES ('u1', 'org-a', 'a@a.com'), ('u2', 'org-b', 'b@b.com')").run();
  db.prepare("INSERT INTO domains VALUES ('d1', 'org-a', 'a.com', 1, 1, 1, 1, 1), ('d2', 'org-b', 'b.com', 1, 1, 0, 0, 1)").run();
  db.prepare("INSERT INTO messages VALUES ('m1', 'u1', 'sent'), ('m2', 'u2', 'sent')").run();
  db.prepare(
    "INSERT INTO outbound_queue VALUES ('q1', 'm1', 'u1', 'a@a.com', 'x@ext.com', 'Hi', 'failed', 3, 8, '550 User unknown', 550, '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z')"
  ).run();
  db.prepare(
    "INSERT INTO outbound_queue VALUES ('q2', 'm2', 'u2', 'b@b.com', 'y@ext.com', 'Secret', 'pending', 1, 8, '421 Try later', 421, '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z')"
  ).run();
  return db;
}

describe("Deliverability dashboard", () => {
  afterEach(() => {
    if (origEdition === undefined) delete process.env.ZINQ_EDITION;
    else process.env.ZINQ_EDITION = origEdition;
  });

  it("gatekeeps deliverability dashboard to Cloud edition only", () => {
    const db = setupDb();
    process.env.ZINQ_EDITION = "community";
    assert.equal(
      canUseCloudFeature(db, { id: "u1", org_id: "org-a" }, "deliverability_dashboard").allowed,
      false
    );
    process.env.ZINQ_EDITION = "cloud";
    assert.equal(
      canUseCloudFeature(db, { id: "u1", org_id: "org-a" }, "deliverability_dashboard").allowed,
      true
    );
  });

  it("scopes queue and domain metrics strictly to caller org", () => {
    const db = setupDb();
    const report = getOrgDeliverabilityReport(db, "org-a");
    assert.equal(report.summary.totalSent, 1);
    assert.equal(report.summary.queuedFailed, 1);
    assert.equal(report.summary.queuedPending, 0);
    assert.equal(report.domains.length, 1);
    assert.equal(report.domains[0].domain, "a.com");
    assert.equal(report.recentQueue.length, 1);
    assert.equal(report.recentQueue[0].recipient, "x@ext.com");
  });
});
