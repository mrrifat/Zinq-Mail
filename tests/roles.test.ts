import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-roles-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import {
  canGrantRole,
  canManageBilling,
  canManageUser,
  checkUserChange,
  effectiveRole,
} from "../src/lib/roles";
import { FREE_ORG_ID } from "../src/lib/free/constants";

function seedOrg(owners: number) {
  const db = getDb();
  const org = `org-${Math.random().toString(36).slice(2)}`;
  db.prepare("INSERT INTO organisations (id, name, slug) VALUES (?, ?, ?)").run(org, org, org);
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', 'pub', 'priv', 1, ?)`
  ).run(`d-${org}`, `${org}.test`, org);
  const mk = (id: string, role: string) => {
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
       VALUES (?, ?, ?, 'x', ?, ?, ?, 'active')`
    ).run(`${org}-${id}`, `${id}@${org}.test`, id, org, `d-${org}`, role);
    return { id: `${org}-${id}`, role, org_id: org };
  };
  const ownerList = Array.from({ length: owners }, (_, i) => mk(`owner${i}`, "owner"));
  return { db, owner: ownerList[0], owner2: ownerList[1], admin: mk("admin", "admin"), member: mk("member", "member") };
}

test("Roles: who may grant which role", () => {
  assert.equal(canGrantRole("owner", "owner"), true);
  assert.equal(canGrantRole("owner", "admin"), true);
  assert.equal(canGrantRole("admin", "member"), true);
  assert.equal(canGrantRole("admin", "admin"), false);
  assert.equal(canGrantRole("admin", "owner"), false);
  assert.equal(canGrantRole("member", "member"), false);
  assert.equal(canManageUser("admin", "member"), true);
  assert.equal(canManageUser("admin", "admin"), false);
  assert.equal(canManageUser("admin", "owner"), false);
});

test("Roles: billing is owner-only", () => {
  assert.equal(canManageBilling("owner"), true);
  assert.equal(canManageBilling("admin"), false);
  assert.equal(canManageBilling("member"), false);
});

test("Roles: Zinq Free users are always members", () => {
  assert.equal(effectiveRole(FREE_ORG_ID, "owner"), "member");
  assert.equal(effectiveRole(FREE_ORG_ID, "admin"), "member");
  assert.equal(effectiveRole("org-x", "admin"), "admin");
  assert.equal(effectiveRole("org-x", "weird"), "member");
});

test("Roles: admin cannot promote themselves or touch owners", () => {
  const { db, owner, admin, member } = seedOrg(1);
  assert.match(checkUserChange(db, admin, admin, { role: "owner" }) ?? "", /own role/);
  assert.ok(checkUserChange(db, admin, member, { role: "owner" }));
  assert.ok(checkUserChange(db, admin, member, { role: "admin" }));
  assert.ok(checkUserChange(db, admin, owner, { role: "member" }));
  assert.ok(checkUserChange(db, admin, owner, { suspend: true }));
  assert.ok(checkUserChange(db, admin, owner, { remove: true }));
  assert.equal(checkUserChange(db, admin, member, { suspend: true }), null);
  assert.equal(checkUserChange(db, admin, member, { remove: true }), null);
});

test("Roles: the last owner can't be removed, a second owner can", () => {
  const one = seedOrg(1);
  // Owner can't demote themselves (self) and nobody can leave an org ownerless.
  assert.ok(checkUserChange(one.db, one.owner, one.owner, { role: "member" }));
  assert.equal(checkUserChange(one.db, one.owner, one.admin, { role: "owner" }), null);
  assert.equal(checkUserChange(one.db, one.owner, one.member, { role: "admin" }), null);

  const two = seedOrg(2);
  assert.equal(checkUserChange(two.db, two.owner, two.owner2!, { role: "member" }), null);
  assert.equal(checkUserChange(two.db, two.owner, two.owner2!, { remove: true }), null);
});

test("Roles: no changes across organizations or inside Zinq Free", () => {
  const a = seedOrg(1);
  const b = seedOrg(1);
  assert.equal(checkUserChange(a.db, a.owner, b.member, { suspend: true }), "User not found");
  const freeActor = { id: "f1", role: "owner", org_id: FREE_ORG_ID };
  const freeTarget = { id: "f2", role: "member", org_id: FREE_ORG_ID };
  assert.equal(checkUserChange(a.db, freeActor, freeTarget, { suspend: true }), "Forbidden");
});
