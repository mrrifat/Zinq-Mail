import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-security-hardening-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { ScimProtectedError, scimDeleteUser, scimSyncGroup, scimUpdateUser } from "../src/lib/compliance/scim";
import { isUnprovenForeignDomain, resolveLocalRecipient } from "../src/lib/mail/routing";
import { sanitizeEmailHtml } from "../src/lib/sanitize-html";
import { assertPublicHost, isPrivateOrReservedIp, isSafePublicUrl } from "../src/lib/ssrf";
import { resolvePlatformRole } from "../src/lib/superadmin-auth";
import { findWritableMessage } from "../src/lib/mail/message-access";
import { setSharedInboxMemberRoles } from "../src/lib/mail/shared-inbox-settings";

function seedOrg(verified = 1) {
  const db = getDb();
  const org = `org-${Math.random().toString(36).slice(2)}`;
  db.prepare("INSERT INTO organisations (id, name, slug) VALUES (?, ?, ?)").run(org, org, org);
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', 'pub', 'priv', ?, ?)`
  ).run(`d-${org}`, `${org}.test`, verified, org);
  const mk = (id: string, role: string) => {
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
       VALUES (?, ?, ?, 'x', ?, ?, ?, 'active')`
    ).run(`${org}-${id}`, `${id}@${org}.test`, id, org, `d-${org}`, role);
    return { id: `${org}-${id}`, email: `${id}@${org}.test`, org_id: org, role };
  };
  return { db, org, domain: `${org}.test`, owner: mk("owner", "owner"), member: mk("member", "member") };
}

test("Directory sync: a group can't take an address on another organisation's domain or an existing mailbox", () => {
  const victim = seedOrg();
  const attacker = seedOrg();
  assert.throws(() => scimSyncGroup(attacker.db, attacker.org, { displayName: victim.owner.email, members: [{ value: attacker.member.email }] }));
  assert.throws(() => scimSyncGroup(attacker.db, attacker.org, { displayName: `new@${victim.domain}`, members: [] }));
  assert.throws(() => scimSyncGroup(attacker.db, attacker.org, { displayName: attacker.owner.email, members: [] }));
  // Mail for the victim still reaches the victim.
  const plan = resolveLocalRecipient(victim.db, victim.owner.email);
  assert.deepEqual(plan?.localTargets.map((t) => t.userId), [victim.owner.id]);
  // A group on its own domain still works.
  scimSyncGroup(attacker.db, attacker.org, { displayName: "team", members: [{ value: attacker.member.email }] });
  assert.deepEqual(resolveLocalRecipient(attacker.db, `team@${attacker.domain}`)?.localTargets.map((t) => t.userId), [attacker.member.id]);
});

test("Mail routing: an alias planted over another organisation's mailbox is ignored", () => {
  const victim = seedOrg();
  const attacker = seedOrg();
  attacker.db
    .prepare("INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES (?, ?, ?, ?, 'group', ?)")
    .run(`a-${attacker.org}`, attacker.org, `d-${attacker.org}`, victim.member.email, JSON.stringify([attacker.member.email]));
  assert.deepEqual(resolveLocalRecipient(victim.db, victim.member.email)?.localTargets.map((t) => t.userId), [victim.member.id]);
});

test("Directory sync: owners and admins can't be suspended or removed, members can", async () => {
  const { db, org, owner, member } = seedOrg();
  assert.throws(() => scimUpdateUser(db, org, owner.id, { active: false }), ScimProtectedError);
  await assert.rejects(scimDeleteUser(db, org, owner.id), ScimProtectedError);
  assert.equal((db.prepare("SELECT status FROM users WHERE id = ?").get(owner.id) as { status: string }).status, "active");
  scimUpdateUser(db, org, member.id, { active: false });
  assert.equal((db.prepare("SELECT status FROM users WHERE id = ?").get(member.id) as { status: string }).status, "suspended");
});

test("Unverified domain: other organisations' mail is not delivered in-house, the organisation's own is", () => {
  const sender = seedOrg();
  const squatter = seedOrg(0);
  assert.equal(isUnprovenForeignDomain(sender.db, squatter.owner.email, sender.member.email), true);
  assert.equal(isUnprovenForeignDomain(sender.db, squatter.owner.email, squatter.member.email), false);
  const proven = seedOrg(1);
  assert.equal(isUnprovenForeignDomain(sender.db, proven.owner.email, sender.member.email), false);
  assert.equal(isUnprovenForeignDomain(sender.db, "someone@elsewhere.example", sender.member.email), false);
});

test("Platform access: a mailbox on an unverified domain never gets it", () => {
  const squatter = seedOrg(0);
  const proven = seedOrg(1);
  const before = process.env.ZINQ_SUPERADMIN_EMAILS;
  process.env.ZINQ_SUPERADMIN_EMAILS = `${squatter.owner.email},${proven.owner.email}`;
  try {
    assert.equal(resolvePlatformRole(squatter.db, squatter.owner), null);
    assert.equal(resolvePlatformRole(proven.db, proven.owner), "owner");
  } finally {
    if (before === undefined) delete process.env.ZINQ_SUPERADMIN_EMAILS;
    else process.env.ZINQ_SUPERADMIN_EMAILS = before;
  }
});

test("Outside requests: private and disguised private addresses are refused", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "::1", "::ffff:7f00:1", "::ffff:a00:1", "fe90::1", "0.0.0.0", "224.0.0.1"]) {
    assert.equal(isPrivateOrReservedIp(ip), true, ip);
  }
  assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);
  assert.equal(await isSafePublicUrl("http://[::ffff:127.0.0.1]/"), false);
  assert.equal(await isSafePublicUrl("http://localhost:3000/"), false);
  assert.equal(await isSafePublicUrl("ftp://example.com/"), false);
  assert.equal(await isSafePublicUrl("https://user:pass@8.8.8.8/"), false);
  assert.equal(await isSafePublicUrl("https://8.8.8.8/"), true);
  // Host names that start like a private IPv6 address are not addresses (fcm.googleapis.com delivers push notifications).
  for (const host of ["fcm.googleapis.com", "fc2.com", "fda.gov", "fe80.example.com"]) {
    assert.doesNotThrow(() => assertPublicHost(`https://${host}/`), host);
  }
  for (const ip of ["fc00::1", "fd12:3456::1", "fe80::1"]) {
    assert.throws(() => assertPublicHost(`https://[${ip}]/`), ip);
  }
});

test("HTML clean-up: event handlers are removed however they are attached", () => {
  for (const html of ["<svg/onload=alert(1)>", '<img src="x"onerror=alert(1)>', "<p onclick='x()'>hi</p>", "<script>alert(1)</script>", "<iframe src=//evil>"]) {
    const out = sanitizeEmailHtml(html);
    assert.equal(/on[a-z]+\s*=|<script|<iframe/i.test(out), false, out);
  }
  assert.equal(sanitizeEmailHtml("<p>Confidential</p>"), "<p>Confidential</p>");
});

test("Shared inbox: leaving the inbox ends the right to change or delete its mail", () => {
  const { db, org, owner, member } = seedOrg();
  const alias = `sa-${org}`;
  db.prepare("INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES (?, ?, ?, ?, 'shared', '[]')")
    .run(alias, org, `d-${org}`, `support@${org}.test`);
  db.prepare("INSERT INTO shared_inbox_members (alias_id, user_id) VALUES (?, ?)").run(alias, member.id);
  db.prepare("INSERT INTO shared_inbox_members (alias_id, user_id) VALUES (?, ?)").run(alias, owner.id);
  // Stored under `member`, the member it happened to be delivered to.
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, shared_alias_id)
     VALUES (?, ?, 't1', 'inbox', 'x@example.com', 'hi', ?)`
  ).run(`m-${org}`, member.id, alias);
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject)
     VALUES (?, ?, 't2', 'inbox', 'x@example.com', 'mine')`
  ).run(`p-${org}`, member.id);

  assert.equal(findWritableMessage(db, `m-${org}`, member.id).ok, true);
  assert.equal(findWritableMessage(db, `m-${org}`, owner.id).ok, true);

  db.prepare("DELETE FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?").run(alias, member.id);
  const left = findWritableMessage(db, `m-${org}`, member.id);
  assert.equal(left.ok, false);
  assert.equal(findWritableMessage(db, `m-${org}`, owner.id).ok, true);

  setSharedInboxMemberRoles(db, alias, { [owner.id]: "readonly" });
  const ro = findWritableMessage(db, `m-${org}`, owner.id);
  assert.equal(ro.ok, false);
  if (!ro.ok) assert.equal(ro.status, 403);

  // Personal mail: only its own mailbox.
  assert.equal(findWritableMessage(db, `p-${org}`, member.id).ok, true);
  assert.equal(findWritableMessage(db, `p-${org}`, owner.id).ok, false);
});
