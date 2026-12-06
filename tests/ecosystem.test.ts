/* eslint-disable @typescript-eslint/no-require-imports */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-eco-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_JWT_SECRET = "test-secret-eco";

const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const { contactToVCard, parseVCard } =
  require("../src/lib/dav/vcard") as typeof import("../src/lib/dav/vcard");
const { eventToIcs, parseIcsEvent } =
  require("../src/lib/dav/ical") as typeof import("../src/lib/dav/ical");
const {
  classifyMessageAiSignals,
  summarizeInbox,
  generateSmartReplies,
  findNewsletters,
} = require("../src/lib/ai/assistant") as typeof import("../src/lib/ai/assistant");
const {
  computeWkdHash,
  computePgpFingerprint,
  lookupRecipientPgpKey,
} = require("../src/lib/crypto/pgp") as typeof import("../src/lib/crypto/pgp");
const { getTranslations } =
  require("../src/lib/i18n/translations") as typeof import("../src/lib/i18n/translations");
const { createApiKey, authenticateApiKey } =
  require("../src/lib/api/keys") as typeof import("../src/lib/api/keys");

function seedTestUser() {
  const db = getDb();
  const domainRow = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
    name: string;
  };
  const userId = crypto.randomUUID();
  const email = `eco-${userId.slice(0, 6)}@${domainRow.name}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Eco User', 'hash', ?, ?, 'owner')`
  ).run(userId, email, domainRow.id, domainRow.org_id);
  return { db, userId, email, orgId: domainRow.org_id };
}

test("CalDAV & CardDAV: vCard and iCalendar round-trip", () => {
  const vcf = contactToVCard({
    id: "c-1",
    email: "alice@example.com",
    name: "Alice Smith",
    company: "Zinq",
    phone: "+15551234",
  });
  const parsedContact = parseVCard(vcf);
  assert.equal(parsedContact.email, "alice@example.com");
  assert.equal(parsedContact.name, "Alice Smith");
  assert.equal(parsedContact.company, "Zinq");

  const ics = eventToIcs({
    id: "ev-1",
    uid: "ev-1@zinq.local",
    summary: "Product Sync",
    location: "Room A",
    start_at: "2026-12-08T10:00:00.000Z",
    end_at: "2026-12-08T11:00:00.000Z",
  });
  const parsedEv = parseIcsEvent(ics);
  assert.equal(parsedEv.uid, "ev-1@zinq.local");
  assert.equal(parsedEv.summary, "Product Sync");
  assert.equal(parsedEv.location, "Room A");
});

test("AI: priority classification, inbox summary, smart replies, and newsletter cleanup", async () => {
  const { db, userId } = seedTestUser();

  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body, is_read)
     VALUES (?, ?, ?, 'inbox', 'boss@acme.com', 'URGENT: Invoice deadline', 'Please review ASAP', 0)`
  ).run(crypto.randomUUID(), userId, crypto.randomUUID());

  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body, is_read)
     VALUES (?, ?, ?, 'inbox', 'newsletter@news.com', 'Weekly Digest', 'Click https://news.com/unsubscribe to opt out', 0)`
  ).run(crypto.randomUUID(), userId, crypto.randomUUID());

  const urgentSig = classifyMessageAiSignals({
    from_email: "boss@acme.com",
    subject: "URGENT: Invoice deadline",
    text_body: "Please review ASAP",
  });
  assert.ok(urgentSig.priorityScore >= 70);
  assert.equal(urgentSig.isNewsletter, false);

  const summary = await summarizeInbox(userId);
  assert.equal(summary.unreadCount, 2);
  assert.ok(summary.urgentCount >= 1);

  const replies = await generateSmartReplies({
    from_name: "Boss",
    from_email: "boss@acme.com",
    subject: "Meeting tomorrow?",
    text_body: "Are you available tomorrow at 10am?",
  });
  assert.equal(replies.replies.length, 3);

  const newsletters = findNewsletters(userId);
  assert.equal(newsletters.length, 1);
  assert.equal(newsletters[0].from_email, "newsletter@news.com");
});

test("PGP/WKD: Z-Base-32 hash, fingerprint, and local lookup", async () => {
  const { db, userId, email } = seedTestUser();
  const hash = computeWkdHash("Alice");
  assert.equal(hash.length, 32);

  // Minimal valid base64 OpenPGP block for fingerprint & dearmor check
  const samplePkt = Buffer.from([0x99, 0x00, 0x06, 0x04, 0x00, 0x00, 0x00, 0x00, 0x01]);
  const armored = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${samplePkt.toString("base64")}\n-----END PGP PUBLIC KEY BLOCK-----`;
  const { fingerprint } = computePgpFingerprint(armored);
  assert.equal(fingerprint.length, 40);

  db.prepare(
    `INSERT INTO pgp_keys (id, user_id, email, fingerprint, public_key_armored, wkd_published)
     VALUES (?, ?, ?, ?, ?, 1)`
  ).run(crypto.randomUUID(), userId, email.toLowerCase(), fingerprint, armored);

  const found = await lookupRecipientPgpKey(email);
  assert.equal(found.source, "local");
  assert.equal(found.fingerprint, fingerprint);
});

test("i18n: English, Chinese, and Arabic RTL translations", () => {
  const en = getTranslations("en");
  const zh = getTranslations("zh");
  const ar = getTranslations("ar");

  assert.equal(en.dir, "ltr");
  assert.equal(zh.dir, "ltr");
  assert.equal(zh.inbox, "收件箱");
  assert.equal(ar.dir, "rtl");
  assert.equal(ar.inbox, "البريد الوارد");
});

test("Public API & MCP: createApiKey and authenticateApiKey", () => {
  const { userId, orgId, email } = seedTestUser();
  const created = createApiKey(userId, orgId, "MCP Test");
  assert.ok(created.rawKey.startsWith("zq_live_"));

  const fakeReq = {
    headers: new Headers({ Authorization: `Bearer ${created.rawKey}` }),
  } as unknown as import("next/server").NextRequest;

  const principal = authenticateApiKey(fakeReq, "mail:read");
  assert.equal(principal?.email, email);
  assert.equal(authenticateApiKey(fakeReq, "nonexistent:scope"), null);
});
