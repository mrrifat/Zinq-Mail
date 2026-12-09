import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-signup-verify-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { getOrgContact, issueSignupCode, saveOrgContact, verifySignupCode } from "../src/lib/cloud/signup-verify";

function issue(email: string, now?: number): string {
  const r = issueSignupCode(getDb(), email, now);
  assert.ok(r.ok, "code issued");
  return (r as { code: string }).code;
}

test("signup code: right code works once, case-insensitive email", () => {
  const code = issue("Owner@Example.test");
  assert.match(code, /^\d{6}$/);
  assert.equal(verifySignupCode(getDb(), "owner@example.test", code), true);
  assert.equal(verifySignupCode(getDb(), "owner@example.test", code), false, "single use");
});

test("signup code: wrong codes lock it after 5 tries", () => {
  const code = issue("lock@example.test");
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.equal(verifySignupCode(getDb(), "lock@example.test", wrong), false);
  assert.equal(verifySignupCode(getDb(), "lock@example.test", code), false, "locked after 5 attempts");
});

test("signup code: expires after 15 minutes", () => {
  const t0 = Date.now();
  const code = issue("late@example.test", t0);
  assert.equal(verifySignupCode(getDb(), "late@example.test", code, t0 + 16 * 60_000), false);
});

test("signup code: only the newest code counts, and sending is limited", () => {
  const first = issue("many@example.test");
  const second = issue("many@example.test");
  issue("many@example.test");
  const fourth = issueSignupCode(getDb(), "many@example.test");
  assert.equal(fourth.ok, false, "4th code in 10 minutes refused");
  if (first !== second) assert.equal(verifySignupCode(getDb(), "many@example.test", first), false);
});

test("signup code: malformed input is refused", () => {
  issue("shape@example.test");
  assert.equal(verifySignupCode(getDb(), "shape@example.test", "12ab56"), false);
  assert.equal(verifySignupCode(getDb(), "nobody@example.test", "123456"), false);
});

test("org contact is stored and replaced per org", () => {
  saveOrgContact(getDb(), "org-c1", "Boss@Example.test");
  assert.equal(getOrgContact(getDb(), "org-c1"), "boss@example.test");
  saveOrgContact(getDb(), "org-c1", "new@example.test");
  assert.equal(getOrgContact(getDb(), "org-c1"), "new@example.test");
  assert.equal(getOrgContact(getDb(), "org-none"), null);
});
