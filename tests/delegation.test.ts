import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-delegation-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import {
  canSendAsDelegate,
  getDelegation,
  grantDelegation,
  listOrgDelegations,
  listSharedWith,
  removeDelegation,
} from "../src/lib/mail/delegation";

function setup() {
  const db = getDb();
  for (const org of ["org-a", "org-b"]) {
    db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES (?, ?, ?, 'team', 'active')").run(org, org, org);
    db.prepare(
      "INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES (?, ?, 'zinq', '', '', 1, ?)"
    ).run(`dom-${org}`, `${org}.test`, org);
  }
  const add = (id: string, email: string, org: string) =>
    db.prepare(
      "INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status) VALUES (?, ?, ?, 'x', ?, ?, 'member', 'active')"
    ).run(id, email, id, `dom-${org}`, org);
  add("boss", "boss@org-a.test", "org-a");
  add("pa", "pa@org-a.test", "org-a");
  add("other", "x@org-b.test", "org-b");
  return db;
}

test("delegation: same organisation only, read vs send, removal", () => {
  const db = setup();
  const boss = { id: "boss", org_id: "org-a", email: "boss@org-a.test" };

  const cross = grantDelegation(db, boss, "x@org-b.test", "read");
  assert.equal(cross.ok, false, "can't share with another organisation");
  assert.equal(grantDelegation(db, boss, "boss@org-a.test", "read").ok, false, "not with yourself");

  const g = grantDelegation(db, boss, "PA@org-a.test", "read");
  assert.ok(g.ok);
  assert.ok(getDelegation(db, "boss", "pa"));
  assert.equal(getDelegation(db, "pa", "boss"), null, "one direction only");
  assert.equal(canSendAsDelegate(db, "pa", "boss@org-a.test"), false, "read access can't send");

  grantDelegation(db, boss, "pa@org-a.test", "send");
  assert.equal(canSendAsDelegate(db, "pa", "boss@org-a.test"), true);
  assert.equal(listSharedWith(db, "pa").length, 1);
  assert.equal(listOrgDelegations(db, "org-b").length, 0, "admins of another org see nothing");

  const id = g.ok ? g.delegation.id : "";
  assert.equal(removeDelegation(db, id, { userId: "other" }), null, "a stranger can't remove it");
  assert.equal(removeDelegation(db, id, { userId: "other", asAdminOfOrg: "org-b" }), null, "nor another org's admin");

  db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'boss'").run();
  assert.equal(getDelegation(db, "boss", "pa"), null, "suspended owner: no access");
  db.prepare("UPDATE users SET status = 'active' WHERE id = 'boss'").run();

  assert.ok(removeDelegation(db, id, { userId: "x-admin", asAdminOfOrg: "org-a" }), "own org admin can remove");
  assert.equal(getDelegation(db, "boss", "pa"), null);
});
