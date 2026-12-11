import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-bounce-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "default.test";

import { getDb } from "../src/lib/db";
import { resolveLocalRecipient } from "../src/lib/mail/routing";
import { explainBounce, deliverBounceNotice } from "../src/lib/mail/bounce-notice";
import { handleMailgunEvent } from "../src/lib/mail/mailgun-events";
import {
  isEmailSuppressed,
  listSuppressions,
  removeSuppression,
} from "../src/lib/mail/suppression";
import { getBlobStorage } from "../src/lib/storage/blob";

function seed() {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug) VALUES ('ob', 'Bounce Co', 'bounce-co')").run();
  db.prepare(
    "INSERT OR IGNORE INTO domains (id, org_id, name, dkim_public_key, dkim_private_key, verified) VALUES ('db1', 'ob', 'bounce.test', 'p', 'k', 1)"
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, org_id, domain_id, role, status, storage_quota_bytes, storage_used_bytes)
     VALUES ('ub1', 'ann@bounce.test', 'Ann', 'h', 'ob', 'db1', 'owner', 'active', 1000000, 0)`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, org_id, domain_id, role, status, storage_quota_bytes, storage_used_bytes)
     VALUES ('ub2', 'full@bounce.test', 'Full', 'h', 'ob', 'db1', 'member', 'active', 1000, 1000)`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, org_id, domain_id, role, status, storage_quota_bytes, storage_used_bytes)
     VALUES ('ub3', 'off@bounce.test', 'Off', 'h', 'ob', 'db1', 'member', 'suspended', 1000000, 0)`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails,
       subject, snippet, text_body, html_body, is_read, is_starred, imap_uid, message_id_header, in_reply_to)
     VALUES ('sent-1', 'ub1', 'thread-1', 'sent', 'ann@bounce.test', 'Ann', '["x@far.test"]', '[]', '[]',
       'Quarterly numbers', '', 'hi', '', 1, 0, 1, '<orig-1@bounce.test>', '')`
  ).run();
  return db;
}

test("incoming: standard SMTP replies for unknown, disabled and full mailboxes", () => {
  const db = seed();
  const unknown = resolveLocalRecipient(db, "nobody@bounce.test");
  assert.deepEqual(unknown?.reject, { code: 550, enhanced: "5.1.1" });
  const off = resolveLocalRecipient(db, "off@bounce.test");
  assert.deepEqual(off?.reject, { code: 550, enhanced: "5.2.1" });
  // Full is temporary: the sending server retries instead of bouncing at once.
  const full = resolveLocalRecipient(db, "full@bounce.test");
  assert.deepEqual(full?.reject, { code: 452, enhanced: "4.2.2" });
  assert.equal(resolveLocalRecipient(db, "someone@elsewhere.test"), null);
});

test("explainBounce gives plain reasons and marks only real hard bounces", () => {
  const nouser = explainBounce({ smtpCode: 550, enhanced: "5.1.1", message: "User unknown", recipient: "a@b.test" });
  assert.equal(nouser.kind, "no_such_user");
  assert.equal(nouser.hard, true);
  assert.equal(nouser.title, "Address not found");
  const full = explainBounce({ smtpCode: 452, message: "4.2.2 The recipient's inbox is out of storage space", recipient: "a@b.test" });
  assert.equal(full.kind, "mailbox_full");
  assert.equal(full.hard, false);
  const spam = explainBounce({ smtpCode: 550, enhanced: "5.7.1", message: "Message rejected as spam", recipient: "a@b.test" });
  assert.equal(spam.kind, "rejected_spam");
  assert.equal(spam.hard, false);
  assert.equal(explainBounce({ recipient: "a@b.test", local: "delayed" }).kind, "delayed");
});

test("bounce notice is a standard DSN, threaded with the original, written once", async () => {
  const db = seed();
  const id = await deliverBounceNotice(db, {
    senderUserId: "ub1",
    fromEmail: "ann@bounce.test",
    recipient: "x@far.test",
    subject: "Quarterly numbers",
    originalMessageId: "orig-1@bounce.test",
    smtpCode: 550,
    enhanced: "5.1.1",
    diagnostic: "550 5.1.1 The email account that you tried to reach does not exist",
    remoteMta: "mx.far.test",
    dedupeKey: "t1",
  });
  assert.ok(id);
  const again = await deliverBounceNotice(db, {
    senderUserId: "ub1", fromEmail: "ann@bounce.test", recipient: "x@far.test", subject: "Quarterly numbers", dedupeKey: "t1",
  });
  assert.equal(again, null, "same notice is not written twice");

  const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as Record<string, string>;
  assert.equal(row.thread_id, "thread-1");
  assert.equal(row.folder, "inbox");
  assert.equal(row.subject, "Delivery failed: Quarterly numbers");
  assert.equal(row.in_reply_to, "<orig-1@bounce.test>");
  assert.match(row.text_body, /Address not found/);
  const raw = (await getBlobStorage().get(row.raw_storage_key))!.toString("utf8");
  assert.match(raw, /Content-Type: multipart\/report; report-type=delivery-status/);
  assert.match(raw, /Final-Recipient: rfc822; x@far.test/);
  assert.match(raw, /Action: failed/);
  assert.match(raw, /Status: 5\.1\.1/);
  assert.match(raw, /Diagnostic-Code: smtp; 550/);
});

test("Mailgun events: hard bounce notifies and blocks per domain, soft bounce never blocks", async () => {
  const db = seed();
  const base = {
    event: "failed",
    severity: "permanent",
    message: { headers: { from: "Ann <ann@bounce.test>", "message-id": "orig-1@bounce.test", subject: "Quarterly numbers" } },
    envelope: { sender: "ann@bounce.test" },
  };
  await handleMailgunEvent(db, {
    ...base, id: "e1", reason: "bounce", recipient: "gone@far.test",
    "delivery-status": { code: 550, "enhanced-code": "5.1.1", message: "No such user", "bounce-type": "hard" },
  });
  assert.equal(isEmailSuppressed(db, "gone@far.test", "bounce.test"), true);
  assert.equal(isEmailSuppressed(db, "gone@far.test", "other.test"), false);
  const notices = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = 'ub1' AND subject LIKE 'Delivery failed%' AND to_emails LIKE '%ann%' AND text_body LIKE '%gone@far.test%'").get() as { n: number };
  assert.equal(Number(notices.n), 1);

  // Full mailbox and spam-filter refusals: notice yes, block no.
  await handleMailgunEvent(db, {
    ...base, id: "e2", reason: "generic", recipient: "busy@far.test",
    "delivery-status": { code: 552, "enhanced-code": "5.2.2", message: "Mailbox full" },
  });
  assert.equal(isEmailSuppressed(db, "busy@far.test", "bounce.test"), false);

  // Temporary failure on a fresh message: no notice yet.
  const sentAt = new Date(Date.now() - 60_000);
  db.prepare("UPDATE messages SET created_at = ? WHERE id = 'sent-1'").run(sentAt.toISOString().slice(0, 19).replace("T", " "));
  const before = (db.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = 'ub1' AND subject LIKE 'Delivery delayed%'").get() as { n: number }).n;
  await handleMailgunEvent(db, { ...base, id: "e3", severity: "temporary", reason: "generic", recipient: "slow@far.test", "delivery-status": { code: 421, message: "Try later" } });
  // Same message 5 hours later: one delay notice, and only one.
  const later = new Date(sentAt.getTime() + 5 * 3600_000);
  await handleMailgunEvent(db, { ...base, id: "e4", severity: "temporary", reason: "generic", recipient: "slow@far.test", "delivery-status": { code: 421, message: "Try later" } }, later);
  await handleMailgunEvent(db, { ...base, id: "e5", severity: "temporary", reason: "generic", recipient: "slow@far.test", "delivery-status": { code: 421, message: "Try later" } }, later);
  const after = (db.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = 'ub1' AND subject LIKE 'Delivery delayed%'").get() as { n: number }).n;
  assert.equal(Number(after) - Number(before), 1);

  // Complaint: blocked for this sending domain only; admins can list and lift it.
  await handleMailgunEvent(db, { event: "complained", recipient: "angry@far.test", message: { headers: { from: "ann@bounce.test" } } });
  const list = listSuppressions(db, ["bounce.test"]);
  assert.ok(list.some((e) => e.email === "angry@far.test" && e.reason === "complaint"));
  assert.equal(listSuppressions(db, ["other.test"]).length, 0);
  assert.equal(removeSuppression(db, "angry@far.test", ["other.test"]) , 0, "another org can't lift it");
  assert.ok(removeSuppression(db, "angry@far.test", ["bounce.test"]) >= 1);
  assert.equal(isEmailSuppressed(db, "angry@far.test", "bounce.test"), false);
});
