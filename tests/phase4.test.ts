import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-phase4-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "cloud.test";

import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";
import { generateDkimKeyPair } from "../src/lib/mail/dkim";
import {
  canAddDomainInOrg,
  canCreateMailboxInOrg,
  checkAndRecordOutboundSend,
  getOrgUsageSummary,
  ZINQ_PLANS,
} from "../src/lib/cloud/plans";
import { getZinqEdition } from "../src/lib/edition";

test("Phase 4: edition switcher respects ZINQ_EDITION", () => {
  const prev = process.env.ZINQ_EDITION;
  delete process.env.ZINQ_EDITION;
  assert.equal(getZinqEdition(), "community");

  process.env.ZINQ_EDITION = "free";
  assert.equal(getZinqEdition(), "free");

  process.env.ZINQ_EDITION = "cloud";
  assert.equal(getZinqEdition(), "cloud");

  if (prev !== undefined) process.env.ZINQ_EDITION = prev;
  else delete process.env.ZINQ_EDITION;
});

test("Phase 4: mailbox-band limits, domain limits, and 90% warning", async () => {
  const db = getDb();
  const solo = ZINQ_PLANS.solo;

  db.prepare(
    `INSERT INTO organisations (
      id, name, slug, plan_id, pooled_quota_bytes, max_mailboxes, max_domains
    ) VALUES ('org-solo', 'Solo Co', 'solo-co', 'solo', ?, ?, ?)`
  ).run(solo.pooledStorageBytes, solo.maxMailboxes, solo.maxDomains);

  const dkim = generateDkimKeyPair("zinq");
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES ('dom-solo', 'solo.test', 'zinq', ?, ?, 1, 'org-solo')`
  ).run(dkim.publicKey, dkim.privateKey);

  // Solo allows 1 domain -> 2nd domain must be blocked
  const domCheck = canAddDomainInOrg(db, "org-solo");
  assert.equal(domCheck.allowed, false);

  const passHash = await hashPassword("Pass1234!");
  for (let i = 1; i <= 3; i++) {
    assert.equal(canCreateMailboxInOrg(db, "org-solo", 1).allowed, true);
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
       VALUES (?, ?, ?, ?, 'dom-solo', 'org-solo', 'member', 'active')`
    ).run(`u-solo-${i}`, `u${i}@solo.test`, `User ${i}`, passHash);
  }

  // 4th mailbox on Solo (max 3) must be blocked
  const fourth = canCreateMailboxInOrg(db, "org-solo", 1);
  assert.equal(fourth.allowed, false);

  const summary = getOrgUsageSummary(db, "org-solo");
  assert.ok(summary);
  assert.equal(summary.mailboxCount, 3);
  assert.equal(summary.nearBandLimit, true);
});

test("Phase 4: Zinq Free enforces 10/day first-week outbound send guard", async () => {
  const db = getDb();
  const free = ZINQ_PLANS.free;
  db.prepare(
    `INSERT OR IGNORE INTO organisations (
      id, name, slug, plan_id, pooled_quota_bytes, max_mailboxes, max_domains
    ) VALUES ('org-free-test', 'Zinq Free', 'zinq-free-test', 'free', ?, -1, 0)`
  ).run(free.pooledStorageBytes);

  const dkim = generateDkimKeyPair("zinq");
  db.prepare(
    `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES ('dom-free-test', 'zinq.email', 'zinq', ?, ?, 1, 'org-free-test')`
  ).run(dkim.publicKey, dkim.privateKey);

  const passHash = await hashPassword("FreePass123!");
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES ('u-free-1', 'newuser@zinq.email', 'New Free', ?, 'dom-free-test', 'org-free-test', 'member', 'active')`
  ).run(passHash);

  const first8 = checkAndRecordOutboundSend(db, "u-free-1", 8);
  assert.equal(first8.allowed, true);
  assert.equal(first8.limit, 10);

  // 3 more would exceed 10/day first-week cap
  const next3 = checkAndRecordOutboundSend(db, "u-free-1", 3);
  assert.equal(next3.allowed, false);
});

test.after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
