import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-account-delete-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");

import { getDb } from "../src/lib/db";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import { getBlobStorage } from "../src/lib/storage/blob";
import { resolveLocalRecipient } from "../src/lib/mail/routing";
import {
  cancelDeletionByToken,
  getScheduledDeletion,
  isAddressRetired,
  purgeDueAccountDeletions,
  scheduleAccountDeletion,
  selfDeleteEligibility,
  sendDeletionReminders,
  cleanReason,
} from "../src/lib/account/deletion";
import type { SystemEmail } from "../src/lib/mail/system-email";

function setup() {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES (?, 'Zinq Free', 'zinq-free', 'free', 'active')`
  ).run(FREE_ORG_ID);
  db.prepare(
    `INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES ('org-biz', 'Biz', 'biz', 'starter', 'active')`
  ).run();
  for (const [id, name, org] of [
    ["dom-app", "zinqmail.app", FREE_ORG_ID],
    ["dom-im", "zinq.im", FREE_ORG_ID],
    ["dom-biz", "biz.test", "org-biz"],
  ]) {
    db.prepare(
      `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES (?, ?, 'zinq', '', '', 1, ?)`
    ).run(id, name, org);
  }
  return db;
}

function addUser(id: string, email: string, domainId: string, orgId: string, role = "member") {
  getDb()
    .prepare(
      `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
       VALUES (?, ?, 'Test', 'x', ?, ?, ?, 'active')`
    )
    .run(id, email, domainId, orgId, role);
}

test("only free/personal users delete themselves; last owner is pointed elsewhere", () => {
  const db = setup();
  addUser("u-free", "sam@zinqmail.app", "dom-app", FREE_ORG_ID);
  addUser("u-owner", "boss@biz.test", "dom-biz", "org-biz", "owner");
  addUser("u-member", "staff@biz.test", "dom-biz", "org-biz");
  assert.deepEqual(selfDeleteEligibility(db, { id: "u-free", org_id: FREE_ORG_ID, role: "member" }), { allowed: true });
  assert.deepEqual(selfDeleteEligibility(db, { id: "u-owner", org_id: "org-biz", role: "owner" }), {
    allowed: false,
    reason: "last_owner",
  });
  assert.deepEqual(selfDeleteEligibility(db, { id: "u-member", org_id: "org-biz", role: "member" }), {
    allowed: false,
    reason: "member",
  });
});

test("schedule suspends at once, cancel token restores, purge removes everything", async () => {
  const db = getDb();
  const email = "sam@zinqmail.app";
  db.prepare(
    `INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES ('al-held', ?, 'dom-im', 'sam@zinq.im', 'reserved', ?)`
  ).run(FREE_ORG_ID, JSON.stringify([email]));
  db.prepare(
    `INSERT INTO sessions (id, user_id, created_at) VALUES ('s1', 'u-free', datetime('now'))`
  ).run();
  db.prepare("INSERT INTO labels (id, user_id, name) VALUES ('l1', 'u-free', 'Mine')").run();
  await getBlobStorage("us").put("raw/m1.eml", Buffer.from("hello"), "message/rfc822");
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, raw_storage_key)
     VALUES ('m1', 'u-free', 't1', 'inbox', 'a@b.test', 'Hi', 'raw/m1.eml')`
  ).run();

  const t0 = new Date("2026-01-01T00:00:00Z");
  const first = scheduleAccountDeletion(db, { id: "u-free", org_id: FREE_ORG_ID, email }, t0);
  const status = () => (db.prepare("SELECT status FROM users WHERE id = 'u-free'").get() as { status: string }).status;
  assert.equal(status(), "suspended");
  const sess = db.prepare("SELECT revoked_at FROM sessions WHERE id = 's1'").get() as { revoked_at: string | null };
  assert.ok(sess.revoked_at, "sessions revoked");
  assert.equal(resolveLocalRecipient(db, email)?.localTargets.length, 0, "mail refused while scheduled");

  assert.equal(cancelDeletionByToken(db, "wrong-token-wrong-token"), null);
  assert.equal(cancelDeletionByToken(db, first.cancelToken), "u-free");
  assert.equal(status(), "active");
  assert.equal(cancelDeletionByToken(db, first.cancelToken), null, "token is single use");

  const again = scheduleAccountDeletion(db, { id: "u-free", org_id: FREE_ORG_ID, email }, t0);
  assert.equal(again.purgeAfter, "2026-01-15T00:00:00.000Z");
  assert.equal((await purgeDueAccountDeletions(db, new Date("2026-01-14T23:00:00Z"))).purged, 0, "not before 14 days");
  assert.equal((await purgeDueAccountDeletions(db, new Date("2026-01-15T00:00:01Z"))).purged, 1);

  assert.equal(db.prepare("SELECT 1 FROM users WHERE id = 'u-free'").get(), undefined);
  assert.equal(db.prepare("SELECT 1 FROM messages WHERE user_id = 'u-free'").get(), undefined);
  assert.equal(db.prepare("SELECT 1 FROM labels WHERE user_id = 'u-free'").get(), undefined);
  assert.equal(db.prepare("SELECT 1 FROM aliases WHERE id = 'al-held'").get(), undefined);
  assert.equal(await getBlobStorage().get("raw/m1.eml").catch(() => null), null, "blob gone");
  assert.equal(isAddressRetired(db, "SAM@zinqmail.app"), true);
  assert.equal(isAddressRetired(db, "sam@zinq.im"), true, "held twin retired too");
  assert.equal(resolveLocalRecipient(db, email)?.rejectedReason, "Mailbox no longer exists");
  assert.equal(getScheduledDeletion(db, "u-free"), null);
  const rec = db.prepare("SELECT status, email_hash FROM account_deletions WHERE user_id = 'u-free' AND status = 'purged'").get() as
    | { status: string; email_hash: string }
    | undefined;
  assert.ok(rec && rec.email_hash.length === 64, "minimal deletion record kept");
});

test("reason is kept, reminder goes out once with a working link, and a final email after purge", async () => {
  const db = getDb();
  addUser("u-rem", "kim@zinqmail.app", "dom-app", FREE_ORG_ID);
  assert.equal(cleanReason("not_using: moved  to\nwork mail"), "not_using: moved to work mail");
  assert.equal(cleanReason("drop table"), "", "unknown reason codes are dropped");

  const sent: SystemEmail[] = [];
  const notify = async (m: SystemEmail) => {
    sent.push(m);
    return true;
  };
  const t0 = new Date("2026-03-01T00:00:00Z");
  const first = scheduleAccountDeletion(db, { id: "u-rem", org_id: FREE_ORG_ID, email: "kim@zinqmail.app" }, t0, {
    reason: "other_address",
    notifyEmail: "kim@example.org",
  });
  const row = () =>
    db.prepare("SELECT reason, notify_email, reminder_sent_at FROM account_deletions WHERE user_id = 'u-rem' ORDER BY requested_at DESC").get() as {
      reason: string;
      notify_email: string | null;
      reminder_sent_at: string | null;
    };
  assert.equal(row().reason, "other_address");

  assert.equal((await sendDeletionReminders(db, new Date("2026-03-05T00:00:00Z"), notify)).reminded, 0, "too early");
  assert.equal((await sendDeletionReminders(db, new Date("2026-03-12T01:00:00Z"), notify)).reminded, 1);
  assert.equal((await sendDeletionReminders(db, new Date("2026-03-13T00:00:00Z"), notify)).reminded, 0, "only once");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "kim@example.org");
  const link = sent[0].action?.url || "";
  const token = new URL(link).searchParams.get("token") || "";
  assert.ok(token.length > 20, "reminder carries a cancel link");

  // Both the first email's link and the reminder's link cancel.
  assert.equal(cancelDeletionByToken(db, token), "u-rem");
  assert.equal(row().notify_email, null, "address forgotten once cancelled");
  scheduleAccountDeletion(db, { id: "u-rem", org_id: FREE_ORG_ID, email: "kim@zinqmail.app" }, t0, {
    notifyEmail: "kim@example.org",
  });
  assert.equal(cancelDeletionByToken(db, first.cancelToken), null, "old first link is single use");

  sent.length = 0;
  assert.equal((await purgeDueAccountDeletions(db, new Date("2026-03-15T00:00:01Z"), notify)).purged, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /has been deleted/);
  assert.equal(
    (db.prepare("SELECT notify_email FROM account_deletions WHERE user_id = 'u-rem' AND status = 'purged'").get() as {
      notify_email: string | null;
    }).notify_email,
    null,
    "notify address not kept after purge"
  );
});
