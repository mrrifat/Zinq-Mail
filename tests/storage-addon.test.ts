import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "../src/lib/migrations";
import { SqliteAdapter } from "../src/lib/storage/db-adapter";
import { handleCreemWebhookEvent } from "../src/lib/cloud/creem";
import { ZINQ_PLANS } from "../src/lib/cloud/plans";
import {
  canBuyStorage,
  changeStorageBlocks,
  claimStorage,
  getStorageAddon,
  STORAGE_BLOCK_BYTES,
  sweepStorageAddons,
} from "../src/lib/cloud/storage-addon";

import { peekUnclaimedStorage } from "../src/lib/cloud/unclaimed-storage";

process.env.ZINQ_EDITION = "cloud";
process.env.CREEM_API_KEY = "creem_test_x";
process.env.CREEM_PRODUCT_STORAGE_MONTHLY = "prod_storage";
process.env.CREEM_PRODUCT_TEAM_MONTHLY = "prod_team_m";
process.env.CREEM_PRODUCT_BUSINESS_MONTHLY = "prod_biz_m";
process.env.CREEM_PRODUCT_SOLO_MONTHLY = "prod_solo_m";

function setup() {
  const db = new DatabaseSync(":memory:");
  runMigrations(new SqliteAdapter(db));
  db.exec(`CREATE TABLE IF NOT EXISTS personal_plans (
    user_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'inactive', creem_customer_id TEXT,
    creem_subscription_id TEXT, current_period_end TEXT, cancel_at_period_end INTEGER NOT NULL DEFAULT 0, updated_at TEXT
  )`);
  db.prepare("INSERT INTO organisations (id, name, slug) VALUES ('org-s', 'S', 's')").run();
  plan(db, "prod_team_m");
  return db;
}
function plan(db: DatabaseSync, product: string) {
  handleCreemWebhookEvent(db, {
    eventType: "subscription.paid",
    object: { id: "sub_plan", object: "subscription", product, customer: "cust_1", metadata: { orgId: "org-s" } },
  });
}
function storage(db: DatabaseSync, eventType: string, units?: number, id?: string) {
  return handleCreemWebhookEvent(db, {
    id,
    eventType,
    object: {
      id: "sub_store",
      object: "subscription",
      product: { id: "prod_storage" },
      customer: { id: "cust_1" },
      items: units ? [{ units }] : undefined,
      metadata: { kind: "storage", orgId: "org-s", blocks: "2" },
      current_period_end_date: "2027-01-22T00:00:00.000Z",
    },
  });
}
const org = (db: DatabaseSync) =>
  db.prepare("SELECT plan_id, billing_status, pooled_quota_bytes AS q, creem_subscription_id AS sub FROM organisations WHERE id = 'org-s'").get() as {
    plan_id: string; billing_status: string; q: number; sub: string;
  };
const team = ZINQ_PLANS.team.pooledStorageBytes;

test("Extra storage: a payment adds space and leaves the plan alone", () => {
  const db = setup();
  assert.equal(canBuyStorage(db, "org-s"), true);
  const res = storage(db, "subscription.paid", 2);
  assert.equal(res.handled, true);
  assert.equal(res.orgId, undefined, "no plan emails or referral refunds");
  assert.deepEqual({ ...org(db) }, { plan_id: "team", billing_status: "active", q: team + 2 * STORAGE_BLOCK_BYTES, sub: "sub_plan" });
  storage(db, "subscription.active", 2);
  assert.equal(org(db).q, team + 2 * STORAGE_BLOCK_BYTES, "a second event does not add it twice");
});

test("Extra storage: checkout.completed works with units on the checkout", () => {
  const db = setup();
  handleCreemWebhookEvent(db, {
    eventType: "checkout.completed",
    object: {
      id: "ch_1", object: "checkout", units: 3, product: { id: "prod_storage" }, customer: { id: "cust_1" },
      subscription: { id: "sub_store" }, metadata: { kind: "storage", orgId: "org-s" },
    },
  });
  assert.equal(org(db).q, team + 3 * STORAGE_BLOCK_BYTES);
  assert.equal(org(db).sub, "sub_plan");
});

test("Extra storage: stays through a plan change, a failed payment and a scheduled end", () => {
  const db = setup();
  storage(db, "subscription.paid", 1);
  plan(db, "prod_biz_m");
  assert.equal(org(db).q, ZINQ_PLANS.business.pooledStorageBytes + STORAGE_BLOCK_BYTES);
  storage(db, "subscription.past_due", 1);
  assert.equal(org(db).billing_status, "active");
  assert.equal(org(db).q, ZINQ_PLANS.business.pooledStorageBytes + STORAGE_BLOCK_BYTES);
  storage(db, "subscription.scheduled_cancel", 1);
  assert.equal(getStorageAddon(db, "org-s")?.cancelAtPeriodEnd, true);
  assert.equal(org(db).q, ZINQ_PLANS.business.pooledStorageBytes + STORAGE_BLOCK_BYTES);
});

test("Extra storage: ending it removes only the extra, and a late retry can't bring it back", () => {
  const db = setup();
  storage(db, "subscription.paid", 2);
  storage(db, "subscription.canceled");
  assert.equal(org(db).q, team);
  assert.equal(org(db).billing_status, "active");
  storage(db, "subscription.paid", 2);
  assert.equal(org(db).q, team);
});

test("Extra storage: changing the amount calls Creem and moves the limit", async () => {
  const db = setup();
  storage(db, "subscription.paid", 1);
  const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify({ items: [{ id: "sitem_1", price_id: "pprice_1" }] }), { status: 200 });
  }) as typeof fetch;
  try {
    await changeStorageBlocks(db, "org-s", getStorageAddon(db, "org-s")!, 4);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(calls[1].body, {
    items: [{ id: "sitem_1", price_id: "pprice_1", units: 4 }],
    update_behavior: "proration-charge-immediately",
  });
  assert.equal(org(db).q, team + 4 * STORAGE_BLOCK_BYTES);
});

test("Extra storage: works on Solo, and the sweep ends it when the plan ended, with a retry if Creem fails", async () => {
  const db = setup();
  storage(db, "subscription.paid", 1);
  plan(db, "prod_solo_m");
  assert.equal(canBuyStorage(db, "org-s"), true);
  assert.equal(org(db).q, ZINQ_PLANS.solo.pooledStorageBytes + STORAGE_BLOCK_BYTES);
  assert.equal((await sweepStorageAddons(db)).ended, 0);
  handleCreemWebhookEvent(db, {
    eventType: "subscription.canceled",
    object: { id: "sub_plan", object: "subscription", product: "prod_solo_m", customer: "cust_1", metadata: { orgId: "org-s" } },
  });
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response("no", { status: 500 })) as typeof fetch;
    assert.equal((await sweepStorageAddons(db)).ended, 0);
    assert.ok(getStorageAddon(db, "org-s"));
    globalThis.fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch;
    assert.equal((await sweepStorageAddons(db)).ended, 1);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(org(db).q, ZINQ_PLANS.solo.pooledStorageBytes);
});

/** Runs fn and returns the link secrets that were emailed to the buyer. */
async function emailedTokens(fn: () => void): Promise<string[]> {
  const real = globalThis.fetch;
  const env = { key: process.env.MAILGUN_API_KEY, domain: process.env.MAILGUN_DOMAIN };
  const bodies: string[] = [];
  process.env.MAILGUN_API_KEY = "key-test";
  process.env.MAILGUN_DOMAIN = "zinqmail.com";
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const parts = init?.body instanceof FormData ? [...init.body.values()] : [];
    const text = await Promise.all(parts.map((v) => (typeof v === "string" ? v : v.text())));
    bodies.push(text.join("\n").replace(/=\r?\n/g, "").replace(/=3D/g, "="));
    return new Response(JSON.stringify({ id: "x" }), { status: 200 });
  }) as typeof fetch;
  try {
    fn();
    // Sending runs in the background: wait for the first email, then a moment for a wrong second one.
    for (let i = 0; i < 100 && !bodies.length; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 200));
  } finally {
    globalThis.fetch = real;
    if (env.key === undefined) delete process.env.MAILGUN_API_KEY;
    else process.env.MAILGUN_API_KEY = env.key;
    if (env.domain === undefined) delete process.env.MAILGUN_DOMAIN;
    else process.env.MAILGUN_DOMAIN = env.domain;
  }
  return bodies.map((b) => b.match(/claim=([A-Za-z0-9_-]{20,})/)?.[1] || "").filter(Boolean);
}
function direct(db: DatabaseSync, eventType: string, units = 1, periodEnd = "2027-01-23T00:00:00.000Z") {
  return handleCreemWebhookEvent(db, {
    eventType,
    object: {
      id: "sub_direct", object: "subscription", product: { id: "prod_storage" }, customer: { id: "cust_9", email: "buyer@example.net" },
      items: [{ units }], current_period_end_date: periodEnd,
    },
  });
}

test("Extra storage: a direct Creem link payment is kept, emailed once and added by the owner", async () => {
  const db = setup();
  const tokens = await emailedTokens(() => {
    assert.equal(direct(db, "subscription.active", 2).handled, true);
    direct(db, "subscription.paid", 2);
  });
  assert.equal(tokens.length, 1);
  assert.equal(org(db).q, team, "nothing is added before a team is chosen");
  assert.equal(claimStorage(db, "org-s", "wrong-token-wrong-token"), null);
  assert.equal(claimStorage(db, "org-s", tokens[0]), 200);
  assert.deepEqual({ ...org(db) }, { plan_id: "team", billing_status: "active", q: team + 2 * STORAGE_BLOCK_BYTES, sub: "sub_plan" });
  assert.equal(claimStorage(db, "org-s", tokens[0]), null, "the link works once");
  direct(db, "subscription.paid", 2, "2027-02-23T00:00:00.000Z");
  assert.equal(org(db).q, team + 2 * STORAGE_BLOCK_BYTES, "renewals find the team");
  direct(db, "subscription.canceled", 2);
  assert.equal(org(db).q, team);
});

test("Extra storage: an unclaimed renewal sends a new link, and a canceled one can't be used", async () => {
  const db = setup();
  const [first] = await emailedTokens(() => void direct(db, "subscription.paid"));
  const [second] = await emailedTokens(() => void direct(db, "subscription.paid", 1, "2027-02-23T00:00:00.000Z"));
  assert.ok(first && second && first !== second);
  assert.equal(peekUnclaimedStorage(db, first), null);
  assert.equal(peekUnclaimedStorage(db, second)?.blocks, 1);
  direct(db, "subscription.canceled");
  assert.equal(claimStorage(db, "org-s", second), null);
});
