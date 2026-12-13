import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-password-policy-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import {
  checkPasswordPolicy,
  getOrgPasswordPolicy,
  normalizePasswordPolicy,
  orgPasswordError,
  saveOrgPasswordPolicy,
} from "../src/lib/security/password-policy";

test("Password rules: minimum length and letters-and-numbers", () => {
  assert.equal(checkPasswordPolicy("short1", { minLength: 12, requireMixed: false }) !== null, true);
  assert.equal(checkPasswordPolicy("longenoughpassword", { minLength: 12, requireMixed: false }), null);
  assert.equal(checkPasswordPolicy("onlyletterslong", { minLength: 0, requireMixed: true }) !== null, true);
  assert.equal(checkPasswordPolicy("1234567890123", { minLength: 0, requireMixed: true }) !== null, true);
  assert.equal(checkPasswordPolicy("letters4ndnumbers", { minLength: 12, requireMixed: true }), null);
  // No organisation rule: anything passes here (each form keeps its own minimum).
  assert.equal(checkPasswordPolicy("x", { minLength: 0, requireMixed: false }), null);
});

test("Password rules: what an admin types is clamped to 8-64, and 0 switches it off", () => {
  assert.equal(normalizePasswordPolicy({ minLength: 3 }).minLength, 8);
  assert.equal(normalizePasswordPolicy({ minLength: 500 }).minLength, 64);
  assert.equal(normalizePasswordPolicy({ minLength: 0 }).minLength, 0);
  assert.equal(normalizePasswordPolicy({ minLength: 14, requireMixed: true }).requireMixed, true);
});

test("Password rules: saved per organisation, never shared with another one or with Zinq Free", () => {
  const db = getDb();
  saveOrgPasswordPolicy(db, "org-pw-a", { minLength: 14, requireMixed: true });
  assert.deepEqual(getOrgPasswordPolicy(db, "org-pw-a"), { minLength: 14, requireMixed: true });
  assert.deepEqual(getOrgPasswordPolicy(db, "org-pw-b"), { minLength: 0, requireMixed: false });
  assert.equal(orgPasswordError(db, "org-pw-a", "tooshort1") !== null, true);
  assert.equal(orgPasswordError(db, "org-pw-b", "tooshort1"), null);

  // Changing it replaces the old rule.
  saveOrgPasswordPolicy(db, "org-pw-a", { minLength: 0, requireMixed: false });
  assert.equal(orgPasswordError(db, "org-pw-a", "tooshort1"), null);

  saveOrgPasswordPolicy(db, FREE_ORG_ID, { minLength: 20, requireMixed: true });
  assert.deepEqual(getOrgPasswordPolicy(db, FREE_ORG_ID), { minLength: 0, requireMixed: false });
});
