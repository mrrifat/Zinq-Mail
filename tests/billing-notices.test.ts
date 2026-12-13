import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-billing-notices-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { claimNotice } from "../src/lib/billing/notices";

test("billing notice: claimed once per subject, kind and period", () => {
  const db = getDb();
  assert.equal(claimNotice(db, "org-1", "trial_ends_soon", "2026-01-10"), true);
  assert.equal(claimNotice(db, "org-1", "trial_ends_soon", "2026-01-10"), false, "same event again");
  assert.equal(claimNotice(db, "org-1", "trial_ends_soon", "2026-02-10"), true, "a new trial period counts again");
  assert.equal(claimNotice(db, "org-1", "trial_ended", "2026-01-10"), true, "another kind");
  assert.equal(claimNotice(db, "org-2", "trial_ends_soon", "2026-01-10"), true, "another org");
});

test("organisation plan welcome: once per plan, not every renewal", () => {
  const db = getDb();
  assert.equal(claimNotice(db, "org-paid", "org_activated", "sub-org:team"), true);
  assert.equal(claimNotice(db, "org-paid", "org_activated", "sub-org:team"), false, "renewal does not repeat it");
  assert.equal(claimNotice(db, "org-paid", "org_activated", "sub-org:business"), true, "moving to another plan is a new activation");
});

test("Personal welcome: once per subscription, never again at renewal", () => {
  const db = getDb();
  assert.equal(claimNotice(db, "user-1", "personal_activated", "sub-first"), true);
  assert.equal(claimNotice(db, "user-1", "personal_activated", "sub-first"), false, "activation events and renewals share one claim");
  assert.equal(claimNotice(db, "user-1", "personal_activated", "sub-new"), true, "a genuinely new subscription may welcome them again");
});
