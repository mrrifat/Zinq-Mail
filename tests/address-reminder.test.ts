import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-address-reminder-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");

import { getDb } from "../src/lib/db";
import { renderSystemEmail } from "../src/lib/mail/system-email";
import { accountsWithRecoveryEmail, buildAddressReminder } from "../src/lib/security/address-reminder";
import { saveUserPreferences } from "../src/lib/settings/preferences";

function addUser(id: string, email: string, recoveryEmail: string, status = "active") {
  const db = getDb();
  db.prepare(`INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES ('org-r', 'R', 'r', 'starter', 'active')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES ('dom-r', 'r.test', 'zinq', '', '', 1, 'org-r')`
  ).run();
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES (?, ?, 'Test', 'x', 'dom-r', 'org-r', 'member', ?)`
  ).run(id, email, status);
  if (recoveryEmail) saveUserPreferences(db, id, { recoveryEmail });
}

test("Forgot your address: lists only active accounts with exactly this recovery email", () => {
  addUser("r1", "one@r.test", "me_too@example.com");
  addUser("r2", "two@r.test", "Me_Too@example.com");
  addUser("r3", "three@r.test", "meXtoo@example.com"); // "_" must not match any letter
  addUser("r4", "four@r.test", "not-me_too@example.com");
  addUser("r5", "five@r.test", "me_too@example.com", "suspended");
  addUser("r6", "me_too@r.test", "");

  const found = accountsWithRecoveryEmail(getDb(), "  ME_too@example.com ").map((a) => a.email);
  assert.deepEqual(found, ["one@r.test", "two@r.test"]);
});

test("Forgot your address: the email goes to the recovery address and lists the accounts", () => {
  const mail = buildAddressReminder(getDb(), "me_too@example.com");
  assert.ok(mail);
  assert.equal(mail.to, "me_too@example.com");
  const { text, html } = renderSystemEmail(mail);
  for (const body of [text, html]) {
    assert.match(body, /one@r\.test/);
    assert.match(body, /two@r\.test/);
    assert.doesNotMatch(body, /three@r\.test|four@r\.test|five@r\.test/);
  }
  assert.match(text, /These accounts use/);
  assert.doesNotMatch(mail.preview || "", /@/);
});

test("Forgot your address: no email when no account matches", () => {
  assert.equal(buildAddressReminder(getDb(), "nobody@example.com"), null);
  assert.equal(buildAddressReminder(getDb(), "%"), null);
  assert.equal(buildAddressReminder(getDb(), ""), null);
});
