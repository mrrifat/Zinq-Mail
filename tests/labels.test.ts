import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-labels-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { createDefaultLabelsForUser, getDb } from "../src/lib/db";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import {
  ORGANIZATION_DEFAULT_LABELS,
  PERSONAL_DEFAULT_LABELS,
  getDefaultLabelsForAccountType,
  getLabelAccountTypeForOrg,
} from "../src/lib/labels/defaults";

function seedUser(orgId: string, domainName: string): { userId: string } {
  const db = getDb();
  const domainId = `dom-${Math.random().toString(36).slice(2)}`;
  const userId = `usr-${Math.random().toString(36).slice(2)}`;

  db.prepare(
    "INSERT OR IGNORE INTO organisations (id, name, slug) VALUES (?, ?, ?)"
  ).run(orgId, orgId, orgId);
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', 'pub', 'priv', 1, ?)`
  ).run(domainId, domainName, orgId);
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
     VALUES (?, ?, 'Test User', 'x', ?, ?, 'member', 'active')`
  ).run(userId, `${userId}@${domainName}`, orgId, domainId);

  return { userId };
}

test("Labels: account type mapping distinguishes personal vs organization", () => {
  assert.equal(getLabelAccountTypeForOrg(FREE_ORG_ID), "personal");
  assert.equal(getLabelAccountTypeForOrg("org-default"), "organization");
  assert.equal(getLabelAccountTypeForOrg("org-acme-123"), "organization");
  assert.equal(getLabelAccountTypeForOrg(null), "organization");

  assert.deepEqual(
    getDefaultLabelsForAccountType("personal"),
    PERSONAL_DEFAULT_LABELS
  );
  assert.deepEqual(
    getDefaultLabelsForAccountType("organization"),
    ORGANIZATION_DEFAULT_LABELS
  );
});

test("Labels: personal users receive personal starter labels", () => {
  const db = getDb();
  const { userId } = seedUser(FREE_ORG_ID, "zinqmail.app");

  createDefaultLabelsForUser(db, userId, { orgId: FREE_ORG_ID });

  const rows = db
    .prepare("SELECT name, color FROM labels WHERE user_id = ? ORDER BY name ASC")
    .all(userId) as Array<{ name: string; color: string }>;

  assert.deepEqual(
    rows.map((r) => r.name),
    PERSONAL_DEFAULT_LABELS.map((l) => l.name).sort()
  );
  assert.ok(!rows.some((r) => r.name === "Clients" || r.name === "Action Required"));
});

test("Labels: organization users receive organization starter labels", () => {
  const db = getDb();
  const { userId } = seedUser("org-acme-test", "acme.example");

  createDefaultLabelsForUser(db, userId, { orgId: "org-acme-test" });

  const rows = db
    .prepare("SELECT name, color FROM labels WHERE user_id = ? ORDER BY name ASC")
    .all(userId) as Array<{ name: string; color: string }>;

  assert.deepEqual(
    rows.map((r) => r.name),
    ORGANIZATION_DEFAULT_LABELS.map((l) => l.name).sort()
  );
  assert.ok(!rows.some((r) => r.name === "Travel" || r.name === "Newsletters"));
});

test("Labels: resolves account type from users table when orgId is omitted and is idempotent", () => {
  const db = getDb();
  const personal = seedUser(FREE_ORG_ID, "zinq.im");
  const org = seedUser("org-beta-test", "beta.example");

  createDefaultLabelsForUser(db, personal.userId);
  createDefaultLabelsForUser(db, personal.userId);
  createDefaultLabelsForUser(db, org.userId);

  const personalRows = db
    .prepare("SELECT name FROM labels WHERE user_id = ?")
    .all(personal.userId) as Array<{ name: string }>;
  const orgRows = db
    .prepare("SELECT name FROM labels WHERE user_id = ?")
    .all(org.userId) as Array<{ name: string }>;

  assert.equal(personalRows.length, PERSONAL_DEFAULT_LABELS.length);
  assert.equal(orgRows.length, ORGANIZATION_DEFAULT_LABELS.length);
});
