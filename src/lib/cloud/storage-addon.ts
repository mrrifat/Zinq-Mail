import type { DatabaseSync } from "node:sqlite";
import { recordAuditEvent } from "../../../ee/src/audit";
import { FREE_ORG_ID } from "../free/constants";
import { getOrgBillingAccess } from "./billing-access";
import { cancelCreemSubscription, creemGet, creemPost } from "./creem-api";
import { ZINQ_PLANS, type PlanId } from "./plans";
import { dropUnclaimedStorage, saveUnclaimedStorage, takeUnclaimedStorage } from "./unclaimed-storage";

/**
 * Extra storage: a separate monthly Creem subscription, billed per block of
 * 100 GB, on top of a paid plan. It never touches the plan itself, so its
 * payments are handled before the plan events in the webhook.
 */
export const STORAGE_BLOCK_BYTES = 100 * 1024 ** 3;
/** Must match the price of the CREEM_PRODUCT_STORAGE_MONTHLY product in Creem. */
export const STORAGE_BLOCK_PRICE_USD = 5;
export const STORAGE_MAX_BLOCKS = 50;
export const STORAGE_PLANS: ReadonlySet<string> = new Set(["solo", "team", "business", "scale", "enterprise"]);

/** Statuses that still give the space. A failed payment keeps it while Creem retries. */
const LIVE = "('active', 'past_due')";
const ENDED = ["canceled", "expired"];

export interface StorageAddon {
  subscriptionId: string;
  blocks: number;
  status: string;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export function getStorageProductId(): string | null {
  return process.env.CREEM_PRODUCT_STORAGE_MONTHLY?.trim() || null;
}

const readyDbs = new WeakSet<object>();
function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS org_storage_addons (
      subscription_id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      blocks INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      current_period_end TEXT,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT
    )`
  ).run();
  readyDbs.add(db);
}

function nowText(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

export function getStorageAddon(db: DatabaseSync, orgId: string): StorageAddon | null {
  ensureTable(db);
  const row = db
    .prepare(
      `SELECT subscription_id, blocks, status, current_period_end, cancel_at_period_end
       FROM org_storage_addons WHERE org_id = ? AND status IN ${LIVE} ORDER BY blocks DESC, subscription_id`
    )
    .get(orgId) as
    | { subscription_id: string; blocks: number; status: string; current_period_end: string | null; cancel_at_period_end: number }
    | undefined;
  if (!row) return null;
  return {
    subscriptionId: row.subscription_id,
    blocks: Number(row.blocks),
    status: row.status,
    periodEnd: row.current_period_end,
    cancelAtPeriodEnd: Boolean(Number(row.cancel_at_period_end)),
  };
}

export function extraStorageBytes(db: DatabaseSync, orgId: string): number {
  ensureTable(db);
  const row = db
    .prepare(`SELECT COALESCE(SUM(blocks), 0) AS n FROM org_storage_addons WHERE org_id = ? AND status IN ${LIVE}`)
    .get(orgId) as { n: number | string };
  return Number(row.n) * STORAGE_BLOCK_BYTES;
}

/** The team's shared storage: what the plan includes plus the blocks it pays for. */
function applyStorageLimit(db: DatabaseSync, orgId: string) {
  const org = db.prepare("SELECT plan_id FROM organisations WHERE id = ?").get(orgId) as { plan_id: string } | undefined;
  if (!org) return;
  const plan = ZINQ_PLANS[org.plan_id as PlanId] || ZINQ_PLANS.business;
  db.prepare("UPDATE organisations SET pooled_quota_bytes = ? WHERE id = ?").run(
    plan.pooledStorageBytes + extraStorageBytes(db, orgId),
    orgId
  );
}

function setBlocks(db: DatabaseSync, orgId: string, subscriptionId: string, blocks: number) {
  db.prepare("UPDATE org_storage_addons SET blocks = ?, updated_at = ? WHERE subscription_id = ?").run(
    blocks,
    nowText(),
    subscriptionId
  );
  applyStorageLimit(db, orgId);
}

const GRANT = ["checkout.completed", "subscription.active", "subscription.paid", "subscription.update", "subscription.trialing"];

/** Returns null when the event is not about extra storage. */
export function handleStorageEvent(
  db: DatabaseSync,
  eventType: string,
  e: {
    productId: string;
    subscriptionId: string;
    metadata: Record<string, unknown>;
    units: number | null;
    periodEnd: string | null;
    scheduledCancel: boolean;
    customerEmail?: string;
  }
): { handled: boolean } | null {
  ensureTable(db);
  const row = e.subscriptionId
    ? (db.prepare("SELECT org_id, blocks, status FROM org_storage_addons WHERE subscription_id = ?").get(e.subscriptionId) as
        | { org_id: string; blocks: number; status: string }
        | undefined)
    : undefined;
  const product = getStorageProductId();
  if (!row && e.metadata.kind !== "storage" && !(product && e.productId === product)) return null;

  const orgId = row?.org_id || (typeof e.metadata.orgId === "string" ? e.metadata.orgId : "");
  if (!e.subscriptionId) return { handled: false };
  if (!orgId || orgId === FREE_ORG_ID || !db.prepare("SELECT id FROM organisations WHERE id = ?").get(orgId)) {
    // Paid through a direct Creem link: the buyer gets an email to pick the team.
    if (/^subscription\.(canceled|expired|unpaid|paused)$/.test(eventType)) {
      dropUnclaimedStorage(db, e.subscriptionId);
      return { handled: true };
    }
    const ending = eventType === "subscription.scheduled_cancel";
    if (!ending && !GRANT.includes(eventType)) return { handled: false };
    saveUnclaimedStorage(db, {
      subscriptionId: e.subscriptionId,
      blocks: Math.max(1, Math.floor(e.units || 1)),
      periodEnd: e.periodEnd,
      cancelAtPeriodEnd: ending || e.scheduledCancel,
      customerEmail: e.customerEmail || "",
    });
    return { handled: true };
  }
  // Creem never revives an ended subscription, so a late retry must not either.
  if (row && ENDED.includes(row.status)) return { handled: true };

  let status = row?.status || "active";
  let cancelAtPeriodEnd = e.scheduledCancel;
  if (GRANT.includes(eventType)) status = "active";
  else if (eventType === "subscription.scheduled_cancel") cancelAtPeriodEnd = true;
  else if (/^subscription\.(canceled|expired|unpaid|paused|past_due)$/.test(eventType)) status = eventType.split(".")[1];
  else return { handled: false };

  const blocks = Math.max(1, Math.floor(e.units || Number(row?.blocks) || Number(e.metadata.blocks) || 1));
  db.prepare(
    `INSERT INTO org_storage_addons (subscription_id, org_id, blocks, status, current_period_end, cancel_at_period_end, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (subscription_id) DO UPDATE SET
       blocks = excluded.blocks,
       status = excluded.status,
       current_period_end = COALESCE(excluded.current_period_end, org_storage_addons.current_period_end),
       cancel_at_period_end = excluded.cancel_at_period_end,
       updated_at = excluded.updated_at`
  ).run(e.subscriptionId, orgId, blocks, status, e.periodEnd, cancelAtPeriodEnd ? 1 : 0, nowText());
  applyStorageLimit(db, orgId);
  if (!row || row.status !== status || Number(row.blocks) !== blocks) {
    recordAuditEvent(db, {
      orgId,
      action: "billing.storage.changed",
      target: `${blocks * 100} GB`,
      metadata: { eventType, status, subscriptionId: e.subscriptionId },
    });
  }
  return { handled: true };
}

export async function createStorageCheckout(input: {
  orgId: string;
  blocks: number;
  customerEmail: string;
  successUrl: string;
}): Promise<string> {
  const productId = getStorageProductId();
  if (!productId) throw new Error("Extra storage is not available yet");
  const data = await creemPost<{ checkout_url?: string }>("/v1/checkouts", {
    product_id: productId,
    units: input.blocks,
    success_url: input.successUrl,
    request_id: `storage:${input.orgId}:${Date.now()}`,
    customer: { email: input.customerEmail },
    metadata: { kind: "storage", orgId: input.orgId, blocks: input.blocks },
  });
  if (!data.checkout_url) throw new Error("Creem response missing checkout_url");
  return data.checkout_url;
}

/** Changes how many blocks are paid for. Creem charges or credits the difference now. */
export async function changeStorageBlocks(db: DatabaseSync, orgId: string, addon: StorageAddon, blocks: number): Promise<void> {
  const sub = await creemGet<{ items?: Array<{ id: string; price_id?: string; product_id?: string }> }>(
    `/v1/subscriptions?subscription_id=${encodeURIComponent(addon.subscriptionId)}`
  );
  const item = sub.items?.[0];
  if (!item?.id) throw new Error("Creem subscription has no item to change");
  await creemPost(`/v1/subscriptions/${encodeURIComponent(addon.subscriptionId)}`, {
    items: [
      {
        id: item.id,
        ...(item.price_id ? { price_id: item.price_id } : { product_id: item.product_id || getStorageProductId() }),
        units: blocks,
      },
    ],
    update_behavior: "proration-charge-immediately",
  });
  setBlocks(db, orgId, addon.subscriptionId, blocks);
}

/** Stops the renewal. The space stays until the paid month ends. */
export async function cancelStorageAtPeriodEnd(db: DatabaseSync, addon: StorageAddon): Promise<void> {
  await creemPost(`/v1/subscriptions/${encodeURIComponent(addon.subscriptionId)}/cancel`, {
    mode: "scheduled",
    onExecute: "cancel",
  });
  db.prepare("UPDATE org_storage_addons SET cancel_at_period_end = 1, updated_at = ? WHERE subscription_id = ?").run(
    nowText(),
    addon.subscriptionId
  );
}

/** Cancels every extra-storage subscription of a team now. Throws if Creem refuses. */
export async function endStorageAddons(db: DatabaseSync, orgId: string): Promise<void> {
  ensureTable(db);
  const rows = db
    .prepare("SELECT subscription_id FROM org_storage_addons WHERE org_id = ? AND status NOT IN ('canceled', 'expired')")
    .all(orgId) as Array<{ subscription_id: string }>;
  for (const r of rows) {
    await cancelCreemSubscription(r.subscription_id);
    db.prepare("UPDATE org_storage_addons SET status = 'canceled', updated_at = ? WHERE subscription_id = ?").run(
      nowText(),
      r.subscription_id
    );
  }
  if (rows.length) applyStorageLimit(db, orgId);
}

export function canBuyStorage(db: DatabaseSync, orgId: string): boolean {
  const org = db.prepare("SELECT plan_id FROM organisations WHERE id = ?").get(orgId) as { plan_id: string } | undefined;
  return Boolean(org && STORAGE_PLANS.has(org.plan_id)) && getOrgBillingAccess(db, orgId).state === "active";
}

/** Adds storage bought through a direct Creem link to a team. Returns the added GB, or null for a used link. */
export function claimStorage(db: DatabaseSync, orgId: string, token: string): number | null {
  const bought = takeUnclaimedStorage(db, token);
  if (!bought) return null;
  handleStorageEvent(db, "subscription.active", {
    productId: "",
    subscriptionId: bought.subscriptionId,
    metadata: { kind: "storage", orgId },
    units: bought.blocks,
    periodEnd: bought.periodEnd,
    scheduledCancel: bought.cancelAtPeriodEnd,
  });
  return bought.blocks * 100;
}

/** Nobody keeps paying for extra storage after their plan ended or moved to one without it. */
export async function sweepStorageAddons(db: DatabaseSync): Promise<{ ended: number }> {
  ensureTable(db);
  const orgs = db
    .prepare(
      `SELECT DISTINCT a.org_id, o.plan_id FROM org_storage_addons a
       JOIN organisations o ON o.id = a.org_id WHERE a.status NOT IN ('canceled', 'expired')`
    )
    .all() as Array<{ org_id: string; plan_id: string }>;
  let ended = 0;
  for (const o of orgs) {
    if (STORAGE_PLANS.has(o.plan_id) && getOrgBillingAccess(db, o.org_id).state !== "canceled") continue;
    try {
      await endStorageAddons(db, o.org_id);
      ended++;
    } catch (err) {
      console.error("[Zinq Billing] could not end extra storage, will retry:", err);
    }
  }
  return { ended };
}
