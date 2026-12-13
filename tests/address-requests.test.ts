import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-address-requests-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import {
  MAX_PENDING_PER_USER,
  cancelAddressRequest,
  createAddressRequest,
  decideAddressRequest,
  listRequestsForOrg,
} from "../src/lib/mail/address-requests";

function seedOrg() {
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
    return { id: `${org}-${id}`, email: `${id}@${org}.test`, org_id: org };
  };
  return { db, org, domainId: `d-${org}`, admin: mk("admin", "admin"), member: mk("member", "member") };
}

test("Address requests: approving creates an alias that delivers to the requester", () => {
  const { db, org, domainId, admin, member } = seedOrg();
  const made = createAddressRequest(db, member, { localPart: "Sales", domainId, reason: "Customer replies" });
  assert.equal(made.ok, true);
  if (!made.ok) return;
  assert.equal(made.value.address, `sales@${org}.test`);
  assert.equal(db.prepare("SELECT id FROM aliases WHERE address = ?").get(made.value.address), undefined);

  const decided = decideAddressRequest(db, admin, made.value.id, true);
  assert.equal(decided.ok, true);
  const alias = db.prepare("SELECT org_id, type, targets FROM aliases WHERE address = ?").get(`sales@${org}.test`) as {
    org_id: string;
    type: string;
    targets: string;
  };
  assert.equal(alias.org_id, org);
  assert.equal(alias.type, "alias");
  assert.deepEqual(JSON.parse(alias.targets), [member.email]);

  // A decided request can't be decided again.
  const again = decideAddressRequest(db, admin, made.value.id, false);
  assert.equal(again.ok, false);
});

test("Address requests: declining creates nothing", () => {
  const { db, org, domainId, admin, member } = seedOrg();
  const made = createAddressRequest(db, member, { localPart: "billing", domainId });
  assert.equal(made.ok, true);
  if (!made.ok) return;
  const decided = decideAddressRequest(db, admin, made.value.id, false);
  assert.equal(decided.ok && decided.value.status, "declined");
  assert.equal(db.prepare("SELECT id FROM aliases WHERE address = ?").get(`billing@${org}.test`), undefined);
});

test("Address requests: taken names, bad names and other organisations' domains are refused", () => {
  const { db, domainId, member } = seedOrg();
  const other = seedOrg();
  assert.equal(createAddressRequest(db, member, { localPart: "admin", domainId }).ok, false); // an existing mailbox
  assert.equal(createAddressRequest(db, member, { localPart: "has space", domainId }).ok, false);
  assert.equal(createAddressRequest(db, member, { localPart: "x@y", domainId }).ok, false);
  const foreign = createAddressRequest(db, member, { localPart: "sales", domainId: other.domainId });
  assert.equal(foreign.ok, false);
  assert.equal(!foreign.ok && foreign.status, 404);
});

test("Address requests: an admin can't see or decide another organisation's requests", () => {
  const a = seedOrg();
  const b = seedOrg();
  const made = createAddressRequest(a.db, a.member, { localPart: "press", domainId: a.domainId });
  assert.equal(made.ok, true);
  if (!made.ok) return;
  assert.equal(listRequestsForOrg(b.db, b.org).length, 0);
  const decided = decideAddressRequest(b.db, b.admin, made.value.id, true);
  assert.equal(decided.ok, false);
  assert.equal(!decided.ok && decided.status, 404);
  assert.equal(a.db.prepare("SELECT id FROM aliases WHERE address = ?").get(made.value.address), undefined);
});

test("Address requests: Zinq Free users can't ask, and waiting requests are capped", () => {
  const { db, domainId, member } = seedOrg();
  const free = createAddressRequest(db, { id: "free-1", email: "x@zinqmail.app", org_id: FREE_ORG_ID }, { localPart: "x2", domainId });
  assert.equal(free.ok, false);
  assert.equal(!free.ok && free.status, 403);

  for (let i = 0; i < MAX_PENDING_PER_USER; i++) {
    assert.equal(createAddressRequest(db, member, { localPart: `extra${i}`, domainId }).ok, true);
  }
  const over = createAddressRequest(db, member, { localPart: "onemore", domainId });
  assert.equal(over.ok, false);
  assert.equal(!over.ok && over.status, 429);
});

test("Address requests: only the requester can withdraw, and only while it is waiting", () => {
  const { db, domainId, admin, member } = seedOrg();
  const made = createAddressRequest(db, member, { localPart: "events", domainId });
  assert.equal(made.ok, true);
  if (!made.ok) return;
  assert.equal(cancelAddressRequest(db, admin.id, made.value.id), false);
  assert.equal(cancelAddressRequest(db, member.id, made.value.id), true);
  assert.equal(cancelAddressRequest(db, member.id, made.value.id), false);
});
