import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-sender-protection-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");
// Owner emails fail fast instead of looking up real mail servers.
process.env.SMTP_RELAY_HOST = "127.0.0.1";
process.env.SMTP_RELAY_PORT = "9";

import { getDb } from "../src/lib/db";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import { getOrgBillingAccess } from "../src/lib/cloud/billing-access";
import { getPause, recordMailEvent, setPause } from "../src/lib/superadmin/sending-health";
import {
  checkAfterMailEvent,
  checkOutbound,
  getPauseForUser,
  judgeRates,
  ratesFor,
  recordHourlySend,
  scopeForUser,
} from "../src/lib/mail/sender-protection";

function setup() {
  const db = getDb();
  // Protection only runs in the hosted editions; open the database first.
  process.env.ZINQ_EDITION = "cloud";
  db.prepare(
    `INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES (?, 'Zinq Free', 'zinq-free', 'free', 'active')`
  ).run(FREE_ORG_ID);
  for (const [id, name, slug] of [
    ["org-a", "Acme Studio", "acme"],
    ["org-b", "Other Co", "other"],
    ["org-c", "Burst Co", "burst"],
  ]) {
    db.prepare(
      `INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES (?, ?, ?, 'team', 'active')`
    ).run(id, name, slug);
  }
  for (const [id, name, org] of [
    ["dom-a", "acme.test", "org-a"],
    ["dom-b", "other.test", "org-b"],
    ["dom-c", "burst.test", "org-c"],
    ["dom-f", "zinqmail.app", FREE_ORG_ID],
  ]) {
    db.prepare(
      `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES (?, ?, 'zinq', '', '', 1, ?)`
    ).run(id, name, org);
  }
  for (const [id, email, dom, org, role] of [
    ["u-a1", "boss@acme.test", "dom-a", "org-a", "owner"],
    ["u-b1", "me@other.test", "dom-b", "org-b", "owner"],
    ["u-c1", "me@burst.test", "dom-c", "org-c", "owner"],
    ["u-f1", "sam@zinqmail.app", "dom-f", FREE_ORG_ID, "member"],
    ["u-f2", "kim@zinqmail.app", "dom-f", FREE_ORG_ID, "member"],
  ]) {
    db.prepare(
      `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
       VALUES (?, ?, 'Test', 'x', ?, ?, ?, 'active')`
    ).run(id, email, dom, org, role);
  }
  return db;
}

function logSends(userId: string, count: number) {
  const today = new Date().toISOString().slice(0, 10);
  getDb()
    .prepare(
      `INSERT INTO outbound_send_log (user_id, sent_date, count) VALUES (?, ?, ?)
       ON CONFLICT(user_id, sent_date) DO UPDATE SET count = outbound_send_log.count + excluded.count`
    )
    .run(userId, today, count);
}

const msg = (from: string) => ({ fromEmail: from, to: ["x@gmail.test"], subject: "Hi", textBody: "Hello", htmlBody: "" });

test("rate lines: small numbers never pause, real problems do", () => {
  assert.equal(judgeRates({ sent: 20, bounced: 3, complained: 0 }), null); // 15% but only 3 bounces
  assert.equal(judgeRates({ sent: 1000, bounced: 40, complained: 0 }), null); // 4%
  assert.equal(judgeRates({ sent: 100, bounced: 12, complained: 0 })?.kind, "bounces");
  assert.equal(judgeRates({ sent: 5000, bounced: 0, complained: 2 }), null); // under the minimum
  assert.equal(judgeRates({ sent: 1000, bounced: 0, complained: 3 })?.kind, "complaints");
  assert.equal(judgeRates({ sent: 10000, bounced: 0, complained: 9 }), null); // 0.09%
});

test("free accounts are judged one by one, never the shared free organisation", async () => {
  const db = setup();
  assert.deepEqual(scopeForUser(db, "u-f1"), { type: "user", id: "u-f1" });
  assert.deepEqual(scopeForUser(db, "u-a1"), { type: "org", id: "org-a" });

  logSends("u-f1", 40);
  for (let i = 0; i < 12; i++) {
    recordMailEvent(db, "bounced", `gone${i}@x.test`, "zinqmail.app", new Date(), "sam@zinqmail.app");
  }
  assert.equal(ratesFor(db, { type: "user", id: "u-f1" }).bounced, 12);
  assert.equal(await checkAfterMailEvent(db, { senderEmail: "sam@zinqmail.app", senderDomain: "zinqmail.app" }), true);
  assert.equal(getPause(db, { type: "user", id: "u-f1" })?.kind, "bounces");
  assert.equal(getPauseForUser(db, "u-f2"), null);
  assert.equal(getPause(db, { type: "org", id: FREE_ORG_ID }), null);
  assert.equal(getOrgBillingAccess(db, FREE_ORG_ID).canSend, true);

  const blocked = await checkOutbound(db, "u-f1", ["x@gmail.test"], msg("sam@zinqmail.app"));
  assert.equal(blocked.ok, false);
  assert.deepEqual(await checkOutbound(db, "u-f2", ["x@gmail.test"], msg("kim@zinqmail.app")), { ok: true });
});

test("complaints pause an organisation; staff resume starts a fresh window", async () => {
  const db = setup();
  logSends("u-b1", 500);
  for (let i = 0; i < 3; i++) recordMailEvent(db, "complained", `p${i}@x.test`, "other.test", new Date(), "me@other.test");
  assert.equal(await checkAfterMailEvent(db, { senderEmail: "me@other.test", senderDomain: "other.test" }), true);
  const access = getOrgBillingAccess(db, "org-b");
  assert.equal(access.canSend, false);
  assert.match(access.message || "", /marked 3 of your last 500/);

  setPause(db, { type: "org", id: "org-b" }, null);
  assert.equal(getOrgBillingAccess(db, "org-b").canSend, true);
  // The old complaints are before the resume: no instant re-pause.
  assert.equal(await checkAfterMailEvent(db, { senderEmail: "me@other.test", senderDomain: "other.test" }), false);
  assert.equal(getOrgBillingAccess(db, "org-a").canSend, true);
});

test("a sudden burst pauses before the mail goes out", async () => {
  const db = setup();
  recordHourlySend(db, "u-c1", 250);
  const v = await checkOutbound(
    db,
    "u-c1",
    Array.from({ length: 60 }, (_, i) => `r${i}@x.test`),
    msg("me@burst.test")
  );
  assert.equal(v.ok, false);
  assert.equal(getPause(db, { type: "org", id: "org-c" })?.kind, "burst");
});

test("outgoing spam check: clear spam is stopped, three in a day pause sending", async () => {
  const db = setup();
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    seen.push(String(req.headers["user"] || ""));
    req.resume();
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ score: 22, required_score: 15, action: "reject", symbols: { PHISH: { score: 9 } } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  process.env.ZINQ_RSPAMD_URL = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 2; i++) {
      const v = await checkOutbound(db, "u-a1", ["x@gmail.test"], msg("boss@acme.test"));
      assert.equal(v.ok, false);
      assert.equal(getPause(db, { type: "org", id: "org-a" }), null);
    }
    await checkOutbound(db, "u-a1", ["x@gmail.test"], msg("boss@acme.test"));
    assert.equal(getPause(db, { type: "org", id: "org-a" })?.kind, "spam");
    assert.equal(seen[0], "boss@acme.test");
  } finally {
    delete process.env.ZINQ_RSPAMD_URL;
    server.close();
  }
});

test("free trial: low daily limits for each mailbox and the whole organisation, lifted once a plan is paid", async () => {
  const { checkAndRecordOutboundSend, senderOnTrial, TRIAL_DAILY_SEND_PER_MAILBOX, TRIAL_DAILY_SEND_PER_ORG } = await import(
    "../src/lib/cloud/plans"
  );
  const db = setup();
  db.prepare(
    "INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES ('org-t', 'Trial Co', 'trialco', 'team', 'trialing')"
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES ('dom-t', 'trial.test', 'zinq', '', '', 1, 'org-t')"
  ).run();
  for (const n of [1, 2, 3, 4]) {
    db.prepare(
      `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
       VALUES (?, ?, 'Test', 'x', 'dom-t', 'org-t', 'member', 'active')`
    ).run(`u-t${n}`, `p${n}@trial.test`);
  }
  assert.equal(senderOnTrial(db, "u-t1"), true);
  assert.equal(senderOnTrial(db, "u-a1"), false, "a paying organisation is not on trial");
  assert.equal(senderOnTrial(db, "u-f1"), false, "Zinq Free is not a trial");

  // One mailbox: 50 a day.
  assert.equal(checkAndRecordOutboundSend(db, "u-t1", TRIAL_DAILY_SEND_PER_MAILBOX).allowed, true);
  const over = checkAndRecordOutboundSend(db, "u-t1", 1);
  assert.equal(over.allowed, false);
  assert.match(over.reason || "", /free trial/);

  // The organisation together: 150 a day, however many mailboxes it creates.
  assert.equal(checkAndRecordOutboundSend(db, "u-t2", 50).allowed, true);
  assert.equal(checkAndRecordOutboundSend(db, "u-t3", 50).allowed, true);
  const orgOver = checkAndRecordOutboundSend(db, "u-t4", 1);
  assert.equal(orgOver.allowed, false);
  assert.equal(orgOver.limit, TRIAL_DAILY_SEND_PER_ORG);

  // Paying lifts both.
  db.prepare("UPDATE organisations SET billing_status = 'active' WHERE id = 'org-t'").run();
  assert.equal(senderOnTrial(db, "u-t1"), false);
  assert.equal(checkAndRecordOutboundSend(db, "u-t4", 100).allowed, true);
  assert.equal(checkAndRecordOutboundSend(db, "u-t1", 100).allowed, true);
});
