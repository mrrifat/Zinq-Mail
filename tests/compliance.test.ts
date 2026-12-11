import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-compliance-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "comp.test";

import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";
import { generateDkimKeyPair } from "../src/lib/mail/dkim";
import { addSuppression, isEmailSuppressed } from "../src/lib/mail/suppression";
import { sendEmail } from "../src/lib/mail/sender";
import { getClientIp } from "../src/lib/rate-limit";
import { assertPublicHost, isPrivateOrReservedIp } from "../src/lib/ssrf";

test("Compliance: suppression list stores and detects bounced/complained emails", () => {
  const db = getDb();
  assert.equal(isEmailSuppressed(db, "bounced@outside.test", "sender.test"), false);
  addSuppression(db, "Bounced@Outside.Test", "bounce", "Sender.Test");
  assert.equal(isEmailSuppressed(db, "bounced@outside.test", "sender.test"), true);
  // Kept per sending domain: another company can still write to them.
  assert.equal(isEmailSuppressed(db, "bounced@outside.test", "other.test"), false);
});

test("Compliance: getClientIp uses rightmost TRUSTED_PROXY_COUNT entry", () => {
  const headers = new Headers({
    "x-forwarded-for": "1.2.3.4, 203.0.113.9, 10.0.0.5",
  });
  process.env.TRUSTED_PROXY_COUNT = "1";
  assert.equal(getClientIp(headers), "10.0.0.5");

  process.env.TRUSTED_PROXY_COUNT = "2";
  assert.equal(getClientIp(headers), "203.0.113.9");
  delete process.env.TRUSTED_PROXY_COUNT;
});

test("Compliance: SSRF guard blocks private/reserved IPs and allows public hosts", () => {
  assert.equal(isPrivateOrReservedIp("127.0.0.1"), true);
  assert.equal(isPrivateOrReservedIp("10.1.2.3"), true);
  assert.equal(isPrivateOrReservedIp("169.254.169.254"), true);
  assert.equal(isPrivateOrReservedIp("192.168.1.10"), true);
  assert.equal(isPrivateOrReservedIp("::1"), true);
  assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);

  assert.throws(() => assertPublicHost("http://169.254.169.254/latest/meta-data"));
  assert.throws(() => assertPublicHost("localhost"));
  assert.doesNotThrow(() => assertPublicHost("https://accounts.google.com"));
});

test("Compliance: sendEmail blocks dangerous executable attachments outbound", async () => {
  const db = getDb();
  let dom = db
    .prepare("SELECT id, org_id FROM domains WHERE name = 'comp.test'")
    .get() as { id: string; org_id: string } | undefined;
  if (!dom) {
    const dkim = generateDkimKeyPair("zinq");
    db.prepare(
      `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES ('dom-comp', 'comp.test', 'zinq', ?, ?, 1, 'org-default')`
    ).run(dkim.publicKey, dkim.privateKey);
    dom = { id: "dom-comp", org_id: "org-default" };
  }

  const passHash = await hashPassword("CompPass123!");
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES ('u-comp', 'sender@comp.test', 'Sender', ?, ?, ?, 'owner', 'active')`
  ).run(passHash, dom.id, dom.org_id);

  await assert.rejects(
    () =>
      sendEmail({
        senderUserId: "u-comp",
        fromEmail: "sender@comp.test",
        fromName: "Sender",
        to: ["victim@outside.test"],
        subject: "Executable",
        textBody: "Run this",
        htmlBody: "",
        attachments: [
          {
            filename: "invoice.exe",
            contentType: "application/octet-stream",
            size: 10,
            contentBase64: Buffer.from("MZ").toString("base64"),
          },
        ],
      }),
    /Executable attachment/
  );
});

test.after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
