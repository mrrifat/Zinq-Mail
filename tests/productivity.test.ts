import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";

// Isolated temp DB + storage before importing app modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-prod-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_VAPID_PATH = path.join(tmpDir, "vapid.json");
process.env.ZINQ_JWT_SECRET = "test-secret-key-for-productivity";

/* eslint-disable @typescript-eslint/no-require-imports */
const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const { recordContactInteraction, searchAutocompleteContacts } =
  require("../src/lib/contacts") as typeof import("../src/lib/contacts");
const {
  scheduleOutgoingMessage,
  cancelScheduledMessage,
  processDueScheduledMessages,
  unsnoozeDueMessages,
} = require("../src/lib/mail/scheduler") as typeof import("../src/lib/mail/scheduler");
const { parseSearchFilters, buildFtsMatchQuery } =
  require("../src/lib/mail/search") as typeof import("../src/lib/mail/search");
const { getOrCreateVapidKeys } =
  require("../src/lib/push") as typeof import("../src/lib/push");
const {
  parseDmarcRuaXml,
  extractDmarcXmlFromBuffer,
  ingestDmarcReport,
  ingestDmarcForOwner,
  checkIpReputation,
} = require("../src/lib/mail/dmarc-reports") as typeof import("../src/lib/mail/dmarc-reports");
const { canSendAs } =
  require("../src/lib/mail/mail-auth") as typeof import("../src/lib/mail/mail-auth");

function seedUserAndDomain() {
  const db = getDb();
  const domainRow = db
    .prepare("SELECT id, org_id, name FROM domains LIMIT 1")
    .get() as { id: string; org_id: string; name: string };
  const userId = crypto.randomUUID();
  const email = `alice-${userId.slice(0, 8)}@${domainRow.name}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Alice', 'hash', ?, ?, 'owner')`
  ).run(userId, email, domainRow.id, domainRow.org_id);
  return {
    db,
    userId,
    email,
    orgId: domainRow.org_id,
    domainId: domainRow.id,
    domainName: domainRow.name,
  };
}

test("Contacts: recordContactInteraction & searchAutocompleteContacts", () => {
  const { userId, orgId } = seedUserAndDomain();
  recordContactInteraction(userId, "bob@example.com", "Bob Builder");
  recordContactInteraction(userId, "carol@example.com", "Carol Danvers");

  const suggestions = searchAutocompleteContacts(userId, orgId, "bob", 10);
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].email, "bob@example.com");
  assert.equal(suggestions[0].name, "Bob Builder");
  assert.equal(suggestions[0].source, "contact");
});

test("Scheduler: scheduled send, undo cancel, and unsnooze", async () => {
  const { db, userId, email } = seedUserAndDomain();
  const bobEmail = `bob-${Date.now()}@${email.split("@")[1]}`;
  const domainRow = db.prepare("SELECT id, org_id FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
  };
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Bob', 'hash', ?, ?, 'member')`
  ).run(crypto.randomUUID(), bobEmail, domainRow.id, domainRow.org_id);

  // 1. Undo send: schedule & cancel before due
  const undoItem = scheduleOutgoingMessage({
    userId,
    fromEmail: email,
    fromName: "Alice",
    to: [bobEmail],
    cc: [],
    bcc: [],
    subject: "Undo test",
    textBody: "Oops",
    htmlBody: "<p>Oops</p>",
    sendAt: new Date(Date.now() + 60_000).toISOString(),
    kind: "undo",
  });
  const cancelled = cancelScheduledMessage(userId, undoItem.id);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.message?.subject, "Undo test");

  // 2. Scheduled send: due in the past -> processes & delivers locally
  scheduleOutgoingMessage({
    userId,
    fromEmail: email,
    fromName: "Alice",
    to: [bobEmail],
    cc: [],
    bcc: [],
    subject: "Future delivered",
    textBody: "Scheduled hello",
    htmlBody: "<p>Scheduled hello</p>",
    sendAt: new Date(Date.now() - 5_000).toISOString(),
    kind: "scheduled",
  });
  const sent = await processDueScheduledMessages(10);
  assert.equal(sent, 1);

  // 3. Snooze: message in snoozed folder with past snoozed_until returns to inbox
  const snoozeMsgId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, snoozed_until)
     VALUES (?, ?, ?, 'snoozed', 'x@y.com', 'Snoozed item', ?)`
  ).run(
    snoozeMsgId,
    userId,
    crypto.randomUUID(),
    new Date(Date.now() - 1000).toISOString()
  );
  const unsnoozed = unsnoozeDueMessages();
  assert.ok(unsnoozed >= 1);
  const row = db
    .prepare("SELECT folder, snoozed_until FROM messages WHERE id = ?")
    .get(snoozeMsgId) as { folder: string; snoozed_until: string };
  assert.equal(row.folder, "inbox");
  assert.equal(row.snoozed_until, "");
});

test("Search: parseSearchFilters & FTS5 query", () => {
  const parsed = parseSearchFilters(
    "from:alice@example.com has:attachment after:2026-01-01 invoice quarterly"
  );
  assert.equal(parsed.from, "alice@example.com");
  assert.equal(parsed.hasAttachment, true);
  assert.equal(parsed.after, "2026-01-01");
  assert.equal(parsed.text, "invoice quarterly");
  assert.equal(buildFtsMatchQuery(parsed.text), '"invoice"* AND "quarterly"*');

  // Verify FTS5 trigger indexed messages automatically
  const db = getDb();
  const { userId } = seedUserAndDomain();
  const msgId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body)
     VALUES (?, ?, ?, 'inbox', 'billing@acme.com', 'Acme Q4 Invoice', 'Total due $500')`
  ).run(msgId, userId, crypto.randomUUID());

  const hits = db
    .prepare("SELECT message_id FROM messages_fts WHERE messages_fts MATCH ?")
    .all('"Acme"*') as Array<{ message_id: string }>;
  assert.ok(hits.some((h) => h.message_id === msgId));
});

test("Aliases: canSendAs permits owned alias and rejects unowned", () => {
  const { db, userId, email, orgId, domainId, domainName } = seedUserAndDomain();
  const aliasEmail = `support@${domainName}`;
  db.prepare(
    `INSERT INTO aliases (id, org_id, domain_id, address, type, targets)
     VALUES (?, ?, ?, ?, 'alias', ?)`
  ).run(crypto.randomUUID(), orgId, domainId, aliasEmail, JSON.stringify([email]));

  assert.equal(canSendAs(db, userId, email, aliasEmail), true);
  assert.equal(canSendAs(db, userId, email, `ceo@${domainName}`), false);
});

test("PWA Push: VAPID keypair generation is persistent", () => {
  const k1 = getOrCreateVapidKeys();
  const k2 = getOrCreateVapidKeys();
  assert.ok(k1.publicKey.length > 40);
  assert.equal(k1.publicKey, k2.publicKey);
});

test("DMARC: parseDmarcRuaXml, gzip extraction, ingest & private IP check", async () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feedback>
    <report_metadata>
      <org_name>google.com</org_name>
      <email>noreply-dmarc-support@google.com</email>
      <report_id>rep-12345</report_id>
      <date_range><begin>1700000000</begin><end>1700086400</end></date_range>
    </report_metadata>
    <policy_published>
      <domain>zinq.local</domain>
      <p>quarantine</p>
      <pct>100</pct>
    </policy_published>
    <record>
      <row>
        <source_ip>198.51.100.42</source_ip>
        <count>12</count>
        <policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>pass</spf></policy_evaluated>
      </row>
      <identifiers><header_from>zinq.local</header_from></identifiers>
      <auth_results>
        <dkim><domain>zinq.local</domain><result>pass</result></dkim>
        <spf><domain>zinq.local</domain><result>pass</result></spf>
      </auth_results>
    </record>
  </feedback>`;

  const gz = zlib.gzipSync(Buffer.from(sampleXml, "utf8"));
  const extracted = extractDmarcXmlFromBuffer(gz, "google.com!zinq.local!1.xml.gz");
  const parsed = parseDmarcRuaXml(extracted);
  assert.equal(parsed.reportId, "rep-12345");
  assert.equal(parsed.domain, "zinq.local");
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].count, 12);

  const ingest1 = ingestDmarcReport("org-default", extracted);
  assert.equal(ingest1.duplicate, false);
  const ingest2 = ingestDmarcReport("org-default", extracted);
  assert.equal(ingest2.duplicate, true);

  // Shared Zinq report address: filed for the org that owns the domain,
  // dropped for a domain nobody here owns.
  const db = getDb();
  db.prepare("INSERT INTO organisations (id, name, slug) VALUES ('o-dmarc', 'D', 'd-dmarc')").run();
  db.prepare("INSERT INTO domains (id, org_id, name, dkim_public_key, dkim_private_key) VALUES ('d-dmarc', 'o-dmarc', 'owned.test', 'p', 'k')").run();
  const owned = zlib.gzipSync(Buffer.from(sampleXml.replace(/zinq\.local/g, "owned.test").replace("rep-12345", "rep-owned"), "utf8"));
  const stranger = zlib.gzipSync(Buffer.from(sampleXml.replace(/zinq\.local/g, "nobody.test").replace("rep-12345", "rep-none"), "utf8"));
  assert.equal(ingestDmarcForOwner([{ filename: "a.xml.gz", content: owned }, { filename: "b.xml.gz", content: stranger }]), 1);
  const row = db.prepare("SELECT org_id FROM dmarc_reports WHERE report_id = 'rep-owned'").get() as { org_id: string };
  assert.equal(row.org_id, "o-dmarc");

  // On-demand certificates: only autoconfig./autodiscover. of a Zinq domain.
  const { onDemandCertAllowed } = require("../src/lib/mail/tls-names") as typeof import("../src/lib/mail/tls-names");
  assert.equal(onDemandCertAllowed("autoconfig.owned.test"), true);
  assert.equal(onDemandCertAllowed("AUTODISCOVER.owned.test."), true);
  assert.equal(onDemandCertAllowed("www.owned.test"), false);
  assert.equal(onDemandCertAllowed("autoconfig.nobody.test"), false);
  assert.equal(onDemandCertAllowed("autoconfig.x.owned.test"), false);

  const rep = await checkIpReputation("127.0.0.1");
  assert.equal(rep.status, "private");
});
