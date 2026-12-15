import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-superadmin-tools-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");

import { getDb } from "../src/lib/db";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import {
  canDeleteOrg,
  cancelOrgDeletion,
  getScheduledOrgDeletion,
  orgNameMatches,
  purgeDueOrgDeletions,
  scheduleOrgDeletion,
} from "../src/lib/account/org-deletion";
import { getOrgBillingAccess } from "../src/lib/cloud/billing-access";
import { getSendingHealth, recordMailEvent, setSendingPause } from "../src/lib/superadmin/sending-health";
import { addBlock, emailRefusal, isIpBlocked, isReservedFreeName, addReservedName } from "../src/lib/free/abuse-controls";
import { activeAnnouncementsFor, createAnnouncement, endAnnouncement } from "../src/lib/superadmin/announcements";
import { monthlyValueUsd } from "../src/lib/superadmin/revenue";
import { searchUsers, getUserDetail } from "../src/lib/superadmin/user-lookup";
import {
  addFreeDomain,
  ensureFreeOrgAndDomains,
  getActiveFreeDomains,
  getDefaultFreeDomain,
  listFreeDomains,
  removeFreeDomain,
  setDefaultFreeDomain,
  setFreeDomainEnabled,
} from "../src/lib/free/domains-store";
import { savePersonalPlan } from "../src/lib/free/personal";
import { getFreeUsersStats, listFreeUsers } from "../src/lib/superadmin/free-users";

/** Billing rules only apply in the cloud edition; the database is already open. */
function cloud<T>(fn: () => T): T {
  const prev = process.env.ZINQ_EDITION;
  process.env.ZINQ_EDITION = "cloud";
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.ZINQ_EDITION;
    else process.env.ZINQ_EDITION = prev;
  }
}

function setup() {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES (?, 'Zinq Free', 'zinq-free', 'free', 'active')`
  ).run(FREE_ORG_ID);
  db.prepare(
    `INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES ('org-a', 'Acme Studio', 'acme', 'team', 'active')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES ('org-b', 'Other Co', 'other', 'team', 'active')`
  ).run();
  for (const [id, name, org] of [
    ["dom-a", "acme.test", "org-a"],
    ["dom-b", "other.test", "org-b"],
  ]) {
    db.prepare(
      `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES (?, ?, 'zinq', '', '', 1, ?)`
    ).run(id, name, org);
  }
  for (const [id, email, dom, org, role] of [
    ["u-a1", "boss@acme.test", "dom-a", "org-a", "owner"],
    ["u-a2", "team@acme.test", "dom-a", "org-a", "member"],
    ["u-b1", "me@other.test", "dom-b", "org-b", "owner"],
  ]) {
    db.prepare(
      `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
       VALUES (?, ?, 'Test', 'x', ?, ?, ?, 'active')`
    ).run(id, email, dom, org, role);
  }
  return db;
}

test("organisation deletion: suspend, cancel, then purge only that organisation", async () => {
  const db = setup();
  assert.equal(canDeleteOrg(FREE_ORG_ID), false);
  assert.equal(orgNameMatches(db, "org-a", "  acme studio "), true);
  assert.equal(orgNameMatches(db, "org-a", "Acme"), false);

  scheduleOrgDeletion(db, "org-a", { email: "boss@acme.test", kind: "owner" });
  assert.equal((db.prepare("SELECT status FROM organisations WHERE id = 'org-a'").get() as { status: string }).status, "suspended");
  assert.equal(cloud(() => getOrgBillingAccess(db, "org-a").canSend), false);

  cancelOrgDeletion(db, "org-a");
  assert.equal(getScheduledOrgDeletion(db, "org-a"), null);
  assert.equal((db.prepare("SELECT status FROM organisations WHERE id = 'org-a'").get() as { status: string }).status, "active");

  const removed: string[] = [];
  const row = scheduleOrgDeletion(db, "org-a", { email: "staff@zinqmail.com", kind: "staff", reason: "abuse" });
  assert.deepEqual(await purgeDueOrgDeletions(db, new Date(), async (d) => void removed.push(d)), { purged: 0 });
  const res = await purgeDueOrgDeletions(db, new Date(Date.parse(row.purge_after) + 1000), async (d) => void removed.push(d));
  assert.equal(res.purged, 1);
  assert.deepEqual(removed, ["acme.test"]);
  assert.equal(db.prepare("SELECT 1 FROM organisations WHERE id = 'org-a'").get(), undefined);
  assert.equal(db.prepare("SELECT 1 FROM users WHERE org_id = 'org-a'").get(), undefined);
  assert.equal(db.prepare("SELECT 1 FROM domains WHERE org_id = 'org-a'").get(), undefined);
  // The other organisation is untouched.
  assert.ok(db.prepare("SELECT 1 FROM users WHERE id = 'u-b1'").get());
  assert.ok(db.prepare("SELECT 1 FROM domains WHERE id = 'dom-b'").get());
});

test("sending pause turns sending off; bounce rate flags the organisation", () => {
  const db = setup();
  setSendingPause(db, "org-b", { reason: "complaints", by: "staff@zinqmail.com" });
  assert.equal(cloud(() => getOrgBillingAccess(db, "org-b").canSend), false);
  setSendingPause(db, "org-b", null);
  assert.equal(cloud(() => getOrgBillingAccess(db, "org-b").canSend), true);

  for (let i = 0; i < 3; i++) recordMailEvent(db, "bounced", `x${i}@gone.test`, "other.test");
  const row = getSendingHealth(db, 7).find((r) => r.orgId === "org-b");
  assert.ok(row);
  assert.equal(row!.bounced, 3);
  assert.equal(row!.flagged, true);
});

test("free-mail controls: blocks, throwaway addresses, reserved names", () => {
  const db = setup();
  assert.ok(emailRefusal(db, "x@mailinator.com"));
  assert.equal(emailRefusal(db, "x@gmail.com"), null);
  addBlock(db, "domain", "@spam.test", "spam", "staff@zinqmail.com");
  assert.ok(emailRefusal(db, "a@spam.test"));
  assert.equal(addBlock(db, "ip", "not-an-ip", "x", "s"), null);
  addBlock(db, "ip", "203.0.113.0/24", "bots", "staff@zinqmail.com");
  assert.equal(isIpBlocked(db, "203.0.113.9"), true);
  assert.equal(isIpBlocked(db, "198.51.100.1"), false);
  assert.equal(isReservedFreeName(db, "admin"), true);
  assert.equal(isReservedFreeName(db, "rokon-shop"), false);
  addReservedName(db, "Rokon-Shop", "staff@zinqmail.com");
  assert.equal(isReservedFreeName(db, "rokon-shop"), true);
});

test("announcements show for everyone or one organisation, and end", () => {
  const db = setup();
  const now = new Date();
  const all = createAnnouncement(db, {
    message: "Maintenance tonight",
    level: "maintenance",
    startsAt: new Date(now.getTime() - 60000).toISOString(),
    endsAt: new Date(now.getTime() + 3600000).toISOString(),
    by: "s",
  });
  createAnnouncement(db, {
    message: "Only for B",
    level: "info",
    orgId: "org-b",
    startsAt: new Date(now.getTime() - 60000).toISOString(),
    endsAt: new Date(now.getTime() + 3600000).toISOString(),
    by: "s",
  });
  assert.equal(activeAnnouncementsFor(db, "org-a", now).length, 1);
  assert.equal(activeAnnouncementsFor(db, "org-b", now).length, 2);
  endAnnouncement(db, all.id);
  assert.equal(activeAnnouncementsFor(db, "org-a", new Date(Date.now() + 1000)).length, 0);
});

test("revenue per month and user lookup", () => {
  const db = setup();
  assert.equal(monthlyValueUsd("team", "monthly"), 24);
  assert.equal(monthlyValueUsd("team", "yearly"), 19);
  assert.equal(monthlyValueUsd("team", "once"), Math.round((Math.round(19 * 12 * 1.1) / 12) * 100) / 100);
  const hits = searchUsers(db, "other.test");
  assert.ok(hits.some((h) => h.id === "u-b1"));
  const d = getUserDetail(db, "u-b1");
  assert.equal(d?.org.name, "Other Co");
  assert.equal(d?.has2fa, false);
});

test("free domains: seed built-in, add custom, pause/default, refuse removing built-in or in-use", () => {
  const db = setup();
  const initial = listFreeDomains(db);
  assert.equal(initial.length, 2);
  assert.equal(initial[0].domain, "zinqmail.app");
  assert.equal(initial[0].isDefault, true);
  assert.equal(initial[0].builtIn, true);
  assert.equal(initial[0].dkimReady, true);

  // Add custom free domain
  const added = addFreeDomain(db, "zinq.me", "staff@zinqmail.com");
  assert.equal(added.ok, true);
  assert.ok(getActiveFreeDomains(db).includes("zinq.me"));

  // Reject duplicate or org-owned domain
  assert.equal(addFreeDomain(db, "zinq.me", "staff@zinqmail.com").ok, false);
  db.prepare("INSERT OR IGNORE INTO domains (id, name, verified, org_id) VALUES ('dom-b', 'other.test', 1, 'org-b')").run();
  assert.equal(addFreeDomain(db, "other.test", "staff@zinqmail.com").ok, false);

  // Set default & toggle enabled
  assert.equal(setDefaultFreeDomain(db, "zinq.me").ok, true);
  assert.equal(getDefaultFreeDomain(db), "zinq.me");

  // Pausing default promotes another enabled domain
  assert.equal(setFreeDomainEnabled(db, "zinq.me", false).ok, true);
  assert.ok(!getActiveFreeDomains(db).includes("zinq.me"));
  assert.notEqual(getDefaultFreeDomain(db), "zinq.me");

  // Cannot disable all free domains
  for (const dom of getActiveFreeDomains(db)) {
    const remaining = getActiveFreeDomains(db).length;
    const res = setFreeDomainEnabled(db, dom, false);
    if (remaining === 1) assert.equal(res.ok, false);
    else assert.equal(res.ok, true);
  }
  setFreeDomainEnabled(db, "zinqmail.app", true);
  setFreeDomainEnabled(db, "zinq.im", true);

  // Built-in cannot be removed; custom with 0 users can
  assert.equal(removeFreeDomain(db, "zinqmail.app").ok, false);
  assert.equal(removeFreeDomain(db, "zinq.me").ok, true);
  assert.ok(!listFreeDomains(db).some((d) => d.domain === "zinq.me"));
});

test("free users: list, filter by domain/tier/status, and stats", () => {
  const db = setup();
  const domIds = ensureFreeOrgAndDomains(db);
  db.prepare(
    "INSERT OR REPLACE INTO users (id, email, name, password_hash, domain_id, org_id, role, status, storage_quota_bytes) VALUES (?, ?, ?, 'x', ?, ?, 'member', 'active', 1073741824)"
  ).run("u-free-1", "alice@zinqmail.app", "Alice Free", domIds["zinqmail.app"], FREE_ORG_ID);
  db.prepare(
    "INSERT OR REPLACE INTO users (id, email, name, password_hash, domain_id, org_id, role, status, storage_quota_bytes) VALUES (?, ?, ?, 'x', ?, ?, 'member', 'suspended', 1073741824)"
  ).run("u-free-2", "bob@zinq.im", "Bob Free", domIds["zinq.im"], FREE_ORG_ID);

  savePersonalPlan(db, "u-free-1", {
    status: "active",
    periodEnd: new Date(Date.now() + 86400000).toISOString(),
    cancelAtPeriodEnd: true,
  });

  const stats = getFreeUsersStats(db);
  assert.equal(stats.totalUsers, 2);
  assert.equal(stats.personalUsers, 1);
  assert.equal(stats.suspendedUsers, 1);

  assert.equal(listFreeUsers(db, { domain: "zinq.im" }).total, 1);
  assert.equal(listFreeUsers(db, { tier: "personal" }).users[0].id, "u-free-1");
  assert.equal(listFreeUsers(db, { status: "suspended" }).users[0].id, "u-free-2");
  assert.equal(listFreeUsers(db, { q: "alice" }).total, 1);
});
