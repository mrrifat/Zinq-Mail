import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "../src/lib/migrations";
import { SqliteAdapter } from "../src/lib/storage/db-adapter";
import { ensureInviteTables } from "../src/lib/admin/invites";
import { handleCreemWebhookEvent } from "../src/lib/cloud/creem";
import { ZINQ_PLANS } from "../src/lib/cloud/plans";
import { STORAGE_BLOCK_BYTES } from "../src/lib/cloud/storage-addon";
import { mailboxLimitError, planTooSmallReason, setSharedStorage, sweepMailboxLimits } from "../src/lib/cloud/storage-limits";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import { hasStorageCapacity } from "../src/lib/mail/message-cleanup";

process.env.ZINQ_EDITION = "cloud";
process.env.CREEM_PRODUCT_STORAGE_MONTHLY = "prod_storage";
process.env.CREEM_PRODUCT_SOLO_MONTHLY = "prod_solo_m";
process.env.CREEM_PRODUCT_TEAM_MONTHLY = "prod_team_m";
process.env.CREEM_PRODUCT_BUSINESS_MONTHLY = "prod_biz_m";

const GB = 1024 ** 3;
const pool = (p: "solo" | "team" | "business") => ZINQ_PLANS[p].pooledStorageBytes;

/** A team on a Business trial: the owner has the whole space, the others a size of their own. */
function setup() {
  const db = new DatabaseSync(":memory:");
  runMigrations(new SqliteAdapter(db));
  db.exec(`CREATE TABLE IF NOT EXISTS personal_plans (
    user_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'inactive', creem_customer_id TEXT,
    creem_subscription_id TEXT, current_period_end TEXT, cancel_at_period_end INTEGER NOT NULL DEFAULT 0, updated_at TEXT
  )`);
  ensureInviteTables(db);
  db.prepare("INSERT INTO organisations (id, name, slug, plan_id, billing_status, pooled_quota_bytes) VALUES ('org-a', 'A', 'a', 'business', 'trialing', ?)").run(pool("business"));
  db.prepare("INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, org_id) VALUES ('dom-a', 'a.test', 'zinq', 'x', 'x', 'org-a')").run();
  for (const [id, quota] of [["owner", pool("business")], ["small", 5 * GB], ["large", 40 * GB]] as const) {
    db.prepare("INSERT INTO users (id, email, name, password_hash, org_id, domain_id, storage_quota_bytes) VALUES (?, ?, ?, 'x', 'org-a', 'dom-a', ?)").run(id, `${id}@a.test`, id, quota);
  }
  return db;
}
function pay(db: DatabaseSync, product: string) {
  handleCreemWebhookEvent(db, {
    eventType: "subscription.paid",
    object: { id: "sub_plan", object: "subscription", product, customer: "cust_1", metadata: { orgId: "org-a" } },
  });
}
function storage(db: DatabaseSync, eventType: string, units: number) {
  handleCreemWebhookEvent(db, {
    eventType,
    object: { id: "sub_store", object: "subscription", product: "prod_storage", customer: "cust_1", items: [{ units }], metadata: { kind: "storage", orgId: "org-a" } },
  });
}
const limits = (db: DatabaseSync) =>
  Object.fromEntries((db.prepare("SELECT id, storage_quota_bytes AS q FROM users WHERE org_id = 'org-a'").all() as Array<{ id: string; q: number }>).map((u) => [u.id, u.q / GB]));

test("Downgrade: mailbox limits follow the smaller plan, chosen ones that fit stay", () => {
  const db = setup();
  db.prepare("UPDATE organisations SET default_quota_bytes = ? WHERE id = 'org-a'").run(100 * GB);
  db.prepare(
    "INSERT INTO org_invites (id, org_id, domain_id, email, name, personal_email, quota_bytes, token_hash, invited_by, expires_at) VALUES ('i', 'org-a', 'dom-a', 'n@a.test', 'N', 'n@x.test', ?, 'h', 'owner', '2030-01-01')"
  ).run(60 * GB);
  pay(db, "prod_solo_m");
  assert.deepEqual(limits(db), { owner: 15, small: 5, large: 15 });
  assert.equal((db.prepare("SELECT default_quota_bytes AS q FROM organisations WHERE id = 'org-a'").get() as { q: number }).q, 15 * GB);
  assert.equal((db.prepare("SELECT quota_bytes AS q FROM org_invites").get() as { q: number }).q, 15 * GB);
});

test("Upgrade: the owner can use the new space, chosen limits stay", () => {
  const db = setup();
  pay(db, "prod_solo_m");
  db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE id = 'large'").run(10 * GB);
  pay(db, "prod_team_m");
  assert.deepEqual(limits(db), { owner: 150, small: 5, large: 10 });
  db.prepare("UPDATE users SET storage_used_bytes = ? WHERE id = 'owner'").run(20 * GB);
  assert.equal(hasStorageCapacity(db, "owner", GB).ok, true);
  pay(db, "prod_team_m");
  assert.deepEqual(limits(db), { owner: 150, small: 5, large: 10 }, "a renewal changes nothing");
});

test("Extra storage reaches the mailbox, and leaves again when it ends", () => {
  const db = setup();
  pay(db, "prod_solo_m");
  storage(db, "subscription.paid", 1);
  assert.equal(limits(db).owner, 115);
  storage(db, "subscription.canceled", 1);
  assert.equal(limits(db).owner, 15);
});

test("Hourly check corrects a limit left behind by an older plan change", () => {
  const db = setup();
  db.prepare("UPDATE organisations SET plan_id = 'solo', pooled_quota_bytes = ? WHERE id = 'org-a'").run(pool("solo") + STORAGE_BLOCK_BYTES);
  assert.deepEqual(sweepMailboxLimits(db), { corrected: 1 });
  assert.deepEqual(limits(db), { owner: 115, small: 5, large: 40 });
  assert.deepEqual(sweepMailboxLimits(db), { corrected: 0 });
});

test("Free and Personal mailboxes are never touched", () => {
  const db = setup();
  db.prepare("INSERT INTO organisations (id, name, slug, plan_id, pooled_quota_bytes) VALUES (?, 'Free', 'free', 'free', ?)").run(FREE_ORG_ID, GB);
  db.prepare("INSERT INTO users (id, email, name, password_hash, org_id, domain_id, storage_quota_bytes) VALUES ('p', 'p@z.test', 'P', 'x', ?, 'dom-a', ?)").run(FREE_ORG_ID, 10 * GB);
  sweepMailboxLimits(db);
  setSharedStorage(db, FREE_ORG_ID, 2 * GB);
  assert.equal((db.prepare("SELECT storage_quota_bytes AS q FROM users WHERE id = 'p'").get() as { q: number }).q, 10 * GB);
});

test("A mailbox can't be given more than the team shares", () => {
  const db = setup();
  pay(db, "prod_solo_m");
  assert.match(mailboxLimitError(db, "org-a", 16 * GB) || "", /up to 15 GB/);
  assert.equal(mailboxLimitError(db, "org-a", 15 * GB), null);
});

test("A plan smaller than what the team uses is refused with the reason", () => {
  const use = { mailboxCount: 2, domainCount: 1, pooledUsedBytes: 10 * GB };
  const solo = ZINQ_PLANS.solo;
  assert.equal(planTooSmallReason(use, solo, 0), null);
  assert.match(planTooSmallReason({ ...use, mailboxCount: 4 }, solo, 0) || "", /4 mailboxes/);
  assert.match(planTooSmallReason({ ...use, domainCount: 2 }, solo, 0) || "", /2 domains/);
  assert.match(planTooSmallReason({ ...use, pooledUsedBytes: 20 * GB }, solo, 0) || "", /uses 20 GB; Solo has 15 GB/);
  assert.equal(planTooSmallReason({ ...use, pooledUsedBytes: 20 * GB }, solo, STORAGE_BLOCK_BYTES), null, "extra storage counts");
  assert.equal(planTooSmallReason({ ...use, domainCount: 40 }, ZINQ_PLANS.business, 0), null, "unlimited domains");
});
