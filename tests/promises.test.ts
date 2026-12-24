import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-promises-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "zinq.test";
process.env.ZINQ_EDITION = "cloud";
process.env.ZINQ_ALLOW_SQLITE_IN_CLOUD = "true";

import { getDb } from "../src/lib/db";
import { getBlobStorage } from "../src/lib/storage/blob";
import { mayErasePlanEnded, paidPlanEnded, schedulePlanEndedErasures } from "../src/lib/account/plan-ended";
import { cancelOrgDeletion, getScheduledOrgDeletion, purgeDueOrgDeletions } from "../src/lib/account/org-deletion";
import { requestOrgDeletion } from "../src/lib/account/org-deletion-request";
import { MailboxOnHoldError, removeMailbox } from "../src/lib/account/remove-mailbox";
import { ensureBillingTables } from "../src/lib/cloud/billing-access";
import { scimDeleteUser } from "../src/lib/compliance/scim";
import { importMboxBuffer, parseMboxMessages } from "../src/lib/mail/importer";
import { exportMailbox } from "../src/lib/mail/mailbox-export";
import { permanentlyDeleteMessage } from "../src/lib/mail/message-cleanup";
import { countExpiredMail, runRetentionSweep } from "../src/lib/mail/retention-sweep";
import { mustUseSso } from "../src/lib/security/sso-login";
import { saveRetentionPolicy } from "../ee/src/retention";
import { finishSamlLogin, parseCertificates, samlEndpoint, startSamlLogin } from "../ee/src/saml";
import { saveSsoConfig } from "../ee/src/sso";
import { makeIdp, requestIdFromUrl, samlAnswer } from "./saml-idp";

const DAY = 24 * 60 * 60 * 1000;
const APP = "https://app.zinq.test";
const db = getDb();
const blob = getBlobStorage();

// Catches the emails the app sends, so nothing leaves the test.
const sentTo: string[] = [];
const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS"],
  onRcptTo: (address, _session, done) => {
    sentTo.push(address.address);
    done();
  },
  onData: (stream, _session, done) => {
    stream.resume();
    stream.on("end", () => done());
  },
});
before(async () => {
  await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  process.env.SMTP_RELAY_HOST = "127.0.0.1";
  process.env.SMTP_RELAY_PORT = String((smtp.server.address() as AddressInfo).port);
});
after(() => smtp.close(() => undefined));

function addOrg(id: string, plan = "scale", billing = "active") {
  db.prepare("INSERT INTO organisations (id, name, slug, plan_id, billing_status) VALUES (?, ?, ?, ?, ?)").run(id, id, id, plan, billing);
  db.prepare("INSERT INTO domains (id, org_id, name, verified, dkim_public_key, dkim_private_key) VALUES (?, ?, ?, 1, 'p', 'k')").run(`d-${id}`, id, `${id}.test`);
}
function addUser(id: string, org: string, role = "member") {
  db.prepare("INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status) VALUES (?, ?, ?, 'x', ?, ?, ?, 'active')").run(
    id, `${id}@${org}.test`, id, `d-${org}`, org, role
  );
}
async function addMail(id: string, user: string, createdAt: string, extra: { folder?: string; raw?: string; shared?: string } = {}) {
  const raw = extra.raw ?? `raw/${id}`;
  await blob.put(raw, Buffer.from(`Subject: ${id}\r\n\r\nhi`));
  await blob.put(`attachments/${id}/a`, Buffer.from("file"));
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject, text_body, raw_storage_key, shared_alias_id, created_at)
     VALUES (?, ?, ?, ?, 'a@b.test', '[]', ?, 'hi', ?, ?, ?)`
  ).run(id, user, id, extra.folder ?? "inbox", id, raw, extra.shared ?? "", createdAt);
  db.prepare("INSERT INTO attachments (id, message_id, filename, content_type, size, storage_key) VALUES (?, ?, 'a', 'text/plain', 4, ?)").run(`att-${id}`, id, `attachments/${id}/a`);
}
const exists = (id: string) => Boolean(db.prepare("SELECT 1 AS x FROM messages WHERE id = ?").get(id));
const sqlTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 19);
const hold = (org: string, on: boolean, emails: string[] = []) =>
  saveRetentionPolicy(db, org, { retainDays: 365, legalHoldEnabled: on, legalHoldEmails: emails });

test("SAML: a signed answer signs in once, everything else is refused", async () => {
  addOrg("saml");
  const idp = makeIdp(tmpRoot, "idp");
  const other = makeIdp(tmpRoot, "other");
  const sso = saveSsoConfig(db, "saml", {
    provider: "saml", issuer_url: "", client_id: "", client_secret: "", sso_login_url: "https://idp.test/sso",
    certificate_pem: idp.cert, enforce_sso: true, enabled: true,
  });
  const endpoint = samlEndpoint(APP, "saml");
  const start = async () => {
    const { url, requestId } = await startSamlLogin(db, sso, APP);
    assert.ok(url.startsWith("https://idp.test/sso?"));
    assert.equal(requestIdFromUrl(url), requestId);
    return requestId;
  };
  const email = "ann@saml.test";
  const finish = (answer: string, id: string) => finishSamlLogin(db, sso, APP, answer, id);

  const id = await start();
  const good = samlAnswer(idp, { endpoint, requestId: id, email });
  assert.deepEqual(await finish(good, id), [email]);
  await assert.rejects(finish(good, id), /already used/, "the same answer can't be used twice");

  const refused: Array<[string, Partial<Parameters<typeof samlAnswer>[1]>, typeof idp]> = [
    ["signed by someone else", {}, other],
    ["not signed", { sign: false }, idp],
    ["meant for another service", { audience: "https://elsewhere.test" }, idp],
    ["too old", { expired: true }, idp],
  ];
  for (const [why, change, signer] of refused) {
    const next = await start();
    await assert.rejects(finish(samlAnswer(signer, { endpoint, requestId: next, email, ...change }), next), why);
  }

  // A real answer to another request, with only the unsigned outside changed.
  const mine = await start();
  const theirs = await start();
  await assert.rejects(finish(samlAnswer(idp, { endpoint, requestId: theirs, responseTo: mine, email }), mine));
  // An answer whose email was changed after signing.
  const tampered = await start();
  const xml = Buffer.from(samlAnswer(idp, { endpoint, requestId: tampered, email }), "base64").toString();
  await assert.rejects(finish(Buffer.from(xml.replace(email, "owner@saml.test")).toString("base64"), tampered));
  // No request of this browser.
  await assert.rejects(finish(samlAnswer(idp, { endpoint, requestId: "", email }), ""));
});

test("SAML certificates: PEM, several at once and bare base64 are read, rubbish isn't", () => {
  const one = makeIdp(tmpRoot, "one").cert;
  const two = makeIdp(tmpRoot, "two").cert;
  assert.equal(parseCertificates(`${one}\n${two}`)?.length, 2);
  assert.equal(parseCertificates(one.replace(/-----[^-]+-----/g, ""))?.length, 1);
  assert.deepEqual(parseCertificates("  "), []);
  assert.equal(parseCertificates("hello"), null);
});

test("enforced single sign-on never locks owners out", () => {
  assert.equal(mustUseSso(db, "saml", "member"), true);
  assert.equal(mustUseSso(db, "saml", "admin"), true);
  assert.equal(mustUseSso(db, "saml", "owner"), false);
});

test("old mail is only deleted when turned on, and never drafts or held mailboxes", async () => {
  addOrg("keep");
  addUser("kim", "keep");
  addUser("lee", "keep");
  const old = Date.now() - 40 * DAY;
  await addMail("old-sql", "kim", sqlTime(old));
  await addMail("old-iso", "kim", new Date(old).toISOString());
  await addMail("old-draft", "kim", sqlTime(old), { folder: "drafts" });
  await addMail("recent", "kim", sqlTime(Date.now() - 20 * DAY));
  await addMail("held", "lee", sqlTime(old));

  const policy = { retainDays: 30, legalHoldEnabled: true, legalHoldEmails: ["lee@keep.test"] };
  saveRetentionPolicy(db, "keep", policy);
  assert.equal(await runRetentionSweep(db), 0, "saving a number of days alone deletes nothing");

  saveRetentionPolicy(db, "keep", { ...policy, autoDelete: true });
  assert.equal(countExpiredMail(db, "keep", 30), 2);
  assert.equal(await runRetentionSweep(db), 2);
  assert.deepEqual(["old-sql", "old-iso", "old-draft", "recent", "held"].map(exists), [false, false, true, true, true]);
  assert.equal(await blob.get("raw/old-sql"), null);
  assert.equal(await blob.get("attachments/old-sql/a"), null);

  db.prepare("UPDATE organisations SET plan_id = 'team' WHERE id = 'keep'").run();
  saveRetentionPolicy(db, "keep", { ...policy, retainDays: 1, autoDelete: true });
  assert.equal(await runRetentionSweep(db), 0, "a plan without this feature deletes nothing");
});

test("deleting one email keeps the original another mailbox still uses", async () => {
  addOrg("pair");
  addUser("p1", "pair");
  addUser("p2", "pair");
  await addMail("copy1", "p1", sqlTime(Date.now()), { raw: "raw/both" });
  await addMail("copy2", "p2", sqlTime(Date.now()), { raw: "raw/both" });
  assert.equal((await permanentlyDeleteMessage(db, blob, "copy1", "p1")).deleted, true);
  assert.ok(await blob.get("raw/both"));
  assert.equal((await permanentlyDeleteMessage(db, blob, "copy2", "p2")).deleted, true);
  assert.equal(await blob.get("raw/both"), null);
});

test("legal hold blocks every way to delete a mailbox or the organisation", async () => {
  addOrg("court");
  addUser("held1", "court");
  await addMail("evidence", "held1", sqlTime(Date.now()));
  hold("court", true);
  await assert.rejects(removeMailbox(db, "held1"), MailboxOnHoldError);
  await assert.rejects(scimDeleteUser(db, "court", "held1"), MailboxOnHoldError);
  const org = await requestOrgDeletion(db, "court", { email: "x@court.test", kind: "owner" }, { immediate: true });
  assert.equal(org.ok, false);
  assert.ok(exists("evidence"));
  hold("court", false);
  assert.equal(await scimDeleteUser(db, "court", "held1"), true);
  assert.equal(exists("evidence"), false);
});

test("deleting a mailbox removes its files and keeps shared inbox mail", async () => {
  addOrg("team");
  addUser("gone", "team");
  addUser("stays", "team");
  db.prepare("INSERT INTO aliases (id, domain_id, org_id, address, type, targets) VALUES ('al', 'd-team', 'team', 'help@team.test', 'shared', '[]')").run();
  for (const u of ["gone", "stays"]) db.prepare("INSERT INTO shared_inbox_members (alias_id, user_id) VALUES ('al', ?)").run(u);
  await addMail("private", "gone", sqlTime(Date.now()));
  await addMail("shared", "gone", sqlTime(Date.now()), { shared: "al" });
  await removeMailbox(db, "gone");
  assert.equal(await blob.get("raw/private"), null);
  assert.equal(await blob.get("attachments/private/a"), null);
  assert.ok(await blob.get("attachments/shared/a"));
  assert.equal((db.prepare("SELECT user_id FROM messages WHERE id = 'shared'").get() as { user_id: string }).user_id, "stays");
  assert.equal(db.prepare("SELECT 1 AS x FROM users WHERE id = 'gone'").get(), undefined);
});

function setPlan(org: string, status: string, periodEnd: number | null, cycle = "monthly") {
  ensureBillingTables(db);
  db.prepare("UPDATE organisations SET billing_status = ? WHERE id = ?").run(status, org);
  db.prepare("DELETE FROM org_billing WHERE org_id = ?").run(org);
  db.prepare("INSERT INTO org_billing (org_id, billing_cycle, current_period_end) VALUES (?, ?, ?)").run(org, cycle, periodEnd ? sqlTime(periodEnd) : null);
}

test("only a paid plan that really ended counts as ended", () => {
  addOrg("ended");
  const past = Date.now() - DAY;
  const cases: Array<[string, number | null, string, boolean]> = [
    ["canceled", past, "monthly", true],
    ["canceled", Date.now() + DAY, "monthly", false],
    ["active", past, "once", true],
    ["active", past, "monthly", false],
    ["past_due", past, "monthly", false],
    ["unpaid", past, "monthly", false],
    ["paused", past, "monthly", false],
    ["trialing", null, "monthly", false],
  ];
  for (const [status, end, cycle, expected] of cases) {
    setPlan("ended", status, end, cycle);
    assert.equal(paidPlanEnded(db, "ended"), expected, `${status} ${cycle}`);
  }
  assert.equal(paidPlanEnded(db, "org-default"), false);
});

test("an ended plan is erased after two emails and 30 days, and paying again stops it", async () => {
  addUser("boss", "ended", "owner");
  await addMail("bossmail", "boss", sqlTime(Date.now()));
  setPlan("ended", "canceled", Date.now() - DAY);
  const later = (days: number) => new Date(Date.now() + days * DAY);
  const backdate = (kind: string, days: number) =>
    db.prepare("UPDATE billing_notices SET sent_at = ? WHERE subject_id = 'ended' AND kind = ?").run(later(days).toISOString(), kind);

  await schedulePlanEndedErasures(db);
  assert.deepEqual(sentTo.splice(0), ["boss@ended.test"]);
  const row = getScheduledOrgDeletion(db, "ended")!;
  assert.equal(row.requested_kind, "plan_ended");
  assert.equal((db.prepare("SELECT status FROM organisations WHERE id = 'ended'").get() as { status: string }).status, "active");
  await schedulePlanEndedErasures(db);
  assert.equal(sentTo.length, 0, "no second email the next hour");

  await purgeDueOrgDeletions(db, later(31), undefined, mayErasePlanEnded);
  assert.ok(exists("bossmail"), "nothing goes without the reminder");

  // Pays again: stopped for good. Ends again: a new 30 days.
  setPlan("ended", "active", Date.now() + 30 * DAY);
  assert.equal((await schedulePlanEndedErasures(db)).stopped, 1);
  assert.equal(getScheduledOrgDeletion(db, "ended"), null);
  setPlan("ended", "canceled", Date.now() - DAY);
  assert.equal((await schedulePlanEndedErasures(db)).scheduled, 1);
  assert.equal(sentTo.splice(0).length, 1);

  assert.equal((await schedulePlanEndedErasures(db, later(24))).reminded, 1);
  assert.equal(sentTo.splice(0).length, 1);
  backdate("erase_soon", 24);

  // A payment that arrives in the last minute still counts.
  setPlan("ended", "active", later(60).getTime());
  assert.equal((await purgeDueOrgDeletions(db, later(31), undefined, mayErasePlanEnded)).purged, 0);
  setPlan("ended", "canceled", Date.now() - DAY);
  hold("ended", true);
  assert.equal((await purgeDueOrgDeletions(db, later(31), undefined, mayErasePlanEnded)).purged, 0, "legal hold");
  hold("ended", false);
  assert.ok(exists("bossmail"));

  assert.equal((await purgeDueOrgDeletions(db, later(31), undefined, mayErasePlanEnded)).purged, 1);
  assert.equal(exists("bossmail"), false);
  assert.equal(await blob.get("raw/bossmail"), null);
});

test("staff can keep an ended organisation", async () => {
  addOrg("kept");
  addUser("kb", "kept", "owner");
  setPlan("kept", "canceled", Date.now() - DAY);
  await schedulePlanEndedErasures(db);
  cancelOrgDeletion(db, "kept", "they asked for more time");
  assert.equal((await schedulePlanEndedErasures(db)).scheduled, 0);
});

test("mailbox download holds formatting, attachments and odd bytes, and imports back", async () => {
  addOrg("exp");
  addUser("ex", "exp");
  addUser("im", "exp");
  // Stored original in latin1, with a body line that looks like an mbox separator.
  const original = Buffer.from(
    "From: a@b.test\r\nTo: ex@exp.test\r\nSubject: Original\r\nMessage-ID: <orig@b.test>\r\nContent-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: 8bit\r\n\r\nCaf\xe9\r\nFrom here on\r\n>From quoted\r\n",
    "latin1"
  );
  await blob.put("raw/orig", original);
  const add = db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails, subject, text_body, html_body, message_id_header, raw_storage_key, created_at)
     VALUES (?, 'ex', ?, ?, 'a@b.test', 'Ann', '["ex@exp.test"]', '["cc@b.test"]', '["bcc@b.test"]', ?, 'plain', '<b>bold</b>', ?, ?, ?)`
  );
  add.run("m1", "m1", "inbox", "Original", "<orig@b.test>", "raw/orig", "2026-01-01 10:00:00");
  add.run("m2", "m2", "sent", "Rebuilt", "<built@b.test>", "", new Date("2026-01-02T10:00:00Z").toISOString());
  add.run("m3", "m3", "trash", "Deleted", "<del@b.test>", "", "2026-01-03 10:00:00");
  await blob.put("attachments/m2/a", Buffer.from([0, 1, 2, 255]));
  db.prepare("INSERT INTO attachments (id, message_id, filename, content_type, size, storage_key) VALUES ('m2a', 'm2', 'data.bin', 'application/octet-stream', 4, 'attachments/m2/a')").run();

  const parts: Buffer[] = [];
  for await (const part of exportMailbox(db, blob, "ex")) parts.push(part);
  const file = Buffer.concat(parts);
  const messages = parseMboxMessages(file);
  assert.equal(messages.length, 2, "deleted mail is left out");

  const first = await simpleParser(messages[0]);
  assert.equal(first.text?.replace(/\r/g, "").trim(), "Café\nFrom here on\n>From quoted");
  assert.equal(first.headers.get("x-zinq-folder"), "inbox");
  const second = await simpleParser(messages[1]);
  assert.match(String(second.html), /<b>bold<\/b>/);
  assert.deepEqual([...second.attachments[0].content], [0, 1, 2, 255]);
  assert.equal(second.attachments[0].filename, "data.bin");
  assert.match(messages[1].toString(), /cc@b\.test/);
  assert.match(messages[1].toString(), /bcc@b\.test/);

  const result = await importMboxBuffer(db, blob, "im", "inbox", file);
  assert.deepEqual([result.imported, result.failed], [2, 0]);
});
