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

test("system mail bounces are kept apart; each event keeps its reason and sender", async () => {
  const db = setup();
  const { getSendingHealth, getSenderHealth, getMailEvents, isSystemSender } = await import(
    "../src/lib/superadmin/sending-health"
  );
  assert.equal(isSystemSender("no-reply@acme.test"), true);
  assert.equal(isSystemSender("boss@acme.test"), false);

  logSends("u-a1", 10);
  recordMailEvent(db, "bounced", "new@far.test", "acme.test", new Date(), "no-reply@acme.test", { detail: "421 try later" });
  recordMailEvent(db, "bounced", "gone@far.test", "acme.test", new Date(), "boss@acme.test", {
    detail: "550 5.1.1 no such user",
    hard: true,
  });

  const org = getSendingHealth(db).find((o) => o.orgId === "org-a");
  assert.equal(org?.bounced, 1); // the system bounce is not the organisation's
  assert.equal(ratesFor(db, { type: "org", id: "org-a" }).bounced, 1);

  const senders = getSenderHealth(db, 7, Date.now(), FREE_ORG_ID);
  const boss = senders.find((s) => s.email === "boss@acme.test");
  assert.equal(boss?.sent, 10);
  assert.equal(boss?.bounced, 1);
  assert.equal(boss?.orgName, "Acme Studio");
  const sys = senders.find((s) => s.email === "no-reply@acme.test");
  assert.equal(sys?.system, true);
  assert.equal(sys?.flagged, false);

  const ev = getMailEvents(db).find((e) => e.recipient === "gone@far.test");
  assert.equal(ev?.detail, "550 5.1.1 no such user");
  assert.equal(ev?.hard, true);
  assert.equal(ev?.orgId, "org-a");
  assert.equal(getMailEvents(db).find((e) => e.recipient === "new@far.test")?.orgId, null);
});

test("email log search shows who, when and the outcome; do-not-send list is searchable", async () => {
  const db = setup();
  const { searchMailLog, searchSuppressions } = await import("../src/lib/superadmin/mail-log");
  const { addSuppression } = await import("../src/lib/mail/suppression");
  const sentAt = new Date(Date.now() - 60_000).toISOString();
  const add = (id: string, to: string[]) =>
    db
      .prepare(
        `INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject, created_at)
         VALUES (?, 'u-b1', ?, 'sent', 'me@other.test', ?, 'Secret plans', ?)`
      )
      .run(id, id, JSON.stringify(to), sentAt);
  add("log-1", ["Pat <pat@far.test>", "ok@far.test"]);
  addSuppression(db, "old@far.test", "bounce", "other.test", "550 no such user");
  db.prepare("UPDATE domain_suppressions SET created_at = ? WHERE email = 'old@far.test'").run("2020-01-01T00:00:00.000Z");
  add("log-2", ["old@far.test"]);
  recordMailEvent(db, "bounced", "pat@far.test", "other.test", new Date(), "me@other.test", { detail: "550 5.1.1 gone", hard: true });

  const rows = searchMailLog(db, "far.test");
  assert.equal(rows.length, 2);
  const first = rows.find((r) => r.recipients.some((t) => t.email === "pat@far.test"));
  assert.deepEqual(
    first?.recipients.map((t) => [t.email, t.status]),
    [
      ["pat@far.test", "bounced"],
      ["ok@far.test", "sent"],
    ]
  );
  assert.equal(JSON.stringify(rows).includes("Secret plans"), false); // never the subject
  assert.equal(rows.find((r) => r.recipients[0].email === "old@far.test")?.recipients[0].status, "blocked");
  assert.deepEqual(searchMailLog(db, "fa"), []); // too short

  const blocked = searchSuppressions(db, "old@");
  assert.equal(blocked[0]?.orgName, "Other Co");
  assert.equal(blocked[0]?.reason, "bounce");
});

test("30-day trend counts sends, bounces and sign-ups per day", async () => {
  const db = setup();
  const { getDailyTrend } = await import("../src/lib/superadmin/sending-health");
  const days = getDailyTrend(db, 30);
  assert.equal(days.length, 30);
  const today = days[days.length - 1];
  assert.equal(today.date, new Date().toISOString().slice(0, 10));
  assert.ok(today.sent > 0);
  assert.ok(today.bounced > 0);
});

test("domain DNS health and blocklists read answers correctly", async () => {
  const db = setup();
  const { checkDomainHealth, checkBlocklists, queryList } = await import("../src/lib/superadmin/domain-health");
  const err = (code: string) => Object.assign(new Error(code), { code });
  const answers: Record<string, string[]> = {
    "other.test.dbl.spamhaus.org": ["127.0.1.2"],
    "acme.test.dbl.spamhaus.org": ["127.255.255.254"],
    "4.3.2.1.zen.spamhaus.org": ["127.0.0.2"],
  };
  const lookup = async (name: string) => {
    if (answers[name]) return answers[name];
    throw err("ENOTFOUND");
  };
  assert.equal(await queryList("x.bl.test", async () => { throw err("ETIMEOUT"); }), "unknown");

  const ok = { ok: true, records: ["v=x"] };
  const missing = { ok: false, records: [] };
  const verify = async (domain: string) => ({
    mx: ok,
    spf: ok,
    dkim: domain === "acme.test" ? missing : ok,
    dmarc: ok,
  });
  const rows = await checkDomainHealth(db, { verify, lookup });
  const other = rows.find((r) => r.domain === "other.test");
  assert.equal(other?.blocklist, "listed");
  assert.equal(rows[0].domain, "other.test"); // listed first
  const acme = rows.find((r) => r.domain === "acme.test");
  assert.deepEqual(acme?.problems, ["No DKIM key"]);
  assert.equal(acme?.blocklist, "unknown");
  assert.equal(rows.find((r) => r.domain === "zinqmail.app")?.platform, true);

  // A domain our sending service signs for is judged by that service's keys.
  const asked: string[][] = [];
  const signed = await checkDomainHealth(db, {
    lookup,
    serviceKeys: (d) => (d === "acme.test" || d === "other.test" ? ["pdk1._domainkey"] : []),
    verify: async (d, _s, _t, hosts = []) => {
      asked.push(hosts);
      const base = await verify(d);
      return hosts.length ? { ...base, serviceDkim: d === "acme.test" ? ok : missing } : base;
    },
  });
  assert.ok(asked.some((h) => h[0] === "pdk1._domainkey"));
  assert.deepEqual(signed.find((r) => r.domain === "acme.test")?.problems, []);
  assert.deepEqual(signed.find((r) => r.domain === "other.test")?.problems, ["No DKIM key"]);

  const lists = await checkBlocklists(db, { lookup, mxIps: async () => [{ ip: "1.2.3.4", host: "mx.zinqmail.app" }] });
  const ip = lists.find((r) => r.target === "1.2.3.4");
  assert.equal(ip?.results.find((x) => x.list === "zen.spamhaus.org")?.state, "listed");
  assert.equal(ip?.results.find((x) => x.list === "bl.spamcop.net")?.state, "clean");
  assert.equal(lists.find((r) => r.target === "zinqmail.app")?.kind, "domain");
});
