import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ZINQ_PLANS, type PlanId } from "./plans";
import { sendSystemEmail, webmailUrl } from "../mail/system-email";

/**
 * Purchases that reached Creem without a Zinq account behind them, for
 * example when someone pays through a Creem checkout link that a partner
 * shared directly. We keep the purchase and email the buyer a private link;
 * signing up through it (or opening it while signed in as a team owner)
 * attaches the paid plan to their team.
 */

const readyDbs = new WeakSet<object>();
function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS unclaimed_purchases (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      plan_id TEXT NOT NULL,
      cycle TEXT,
      customer_id TEXT,
      subscription_id TEXT,
      customer_email TEXT,
      period_end TEXT,
      created_at TEXT NOT NULL,
      claimed_org_id TEXT,
      claimed_at TEXT
    )`
  ).run();
  readyDbs.add(db);
}

const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const nowText = () => new Date().toISOString().slice(0, 19).replace("T", " ");

export function claimUrl(token: string): string {
  return `${webmailUrl()}/signup?claim=${encodeURIComponent(token)}`;
}

export function saveUnclaimedPurchase(
  db: DatabaseSync,
  p: {
    planId: PlanId;
    cycle: string | null;
    customerId: string;
    subscriptionId: string;
    customerEmail: string;
    periodEnd: string | null;
  }
): void {
  ensureTable(db);
  // One row per Creem subscription (or customer, for one-time payments), so a
  // renewal before the buyer finishes setting up doesn't send a second email.
  const id = p.subscriptionId || p.customerId || crypto.randomUUID();
  const existing = db.prepare("SELECT id FROM unclaimed_purchases WHERE id = ?").get(id);
  if (existing) {
    if (p.periodEnd) {
      db.prepare("UPDATE unclaimed_purchases SET period_end = ? WHERE id = ?").run(p.periodEnd, id);
    }
    return;
  }
  const token = crypto.randomBytes(24).toString("base64url");
  db.prepare(
    `INSERT INTO unclaimed_purchases
       (id, token_hash, plan_id, cycle, customer_id, subscription_id, customer_email, period_end, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, hash(token), p.planId, p.cycle, p.customerId || null, p.subscriptionId || null, p.customerEmail || null, p.periodEnd, nowText());

  console.warn(`[Zinq Billing] payment without a Zinq account (${p.planId}); setup link emailed`);
  if (!p.customerEmail) return;
  const plan = ZINQ_PLANS[p.planId]?.name || "Zinq Mail";
  void sendSystemEmail({
    to: p.customerEmail,
    subject: "Finish setting up Zinq Mail",
    paragraphs: [
      `Thanks for buying Zinq Mail ${plan}. Your payment went through, but there is no Zinq account linked to it yet.`,
      "Use the button below to create your team. The plan you paid for is added as soon as you finish, with no second payment.",
      "Already have a Zinq team? Sign in as its owner first, then open the same link.",
    ],
    action: { label: "Set up my team", url: claimUrl(token) },
    footnote: "Keep this link private: it attaches your payment to whoever uses it first.",
  }).catch(() => false);
}

export interface UnclaimedPurchase {
  id: string;
  plan_id: string;
  cycle: string | null;
  customer_id: string | null;
  subscription_id: string | null;
  period_end: string | null;
}

/** Looks up an open purchase by its link secret without using it. */
export function peekUnclaimedPurchase(db: DatabaseSync, token: string): UnclaimedPurchase | null {
  if (!token || token.length > 200) return null;
  ensureTable(db);
  const row = db
    .prepare(
      "SELECT id, plan_id, cycle, customer_id, subscription_id, period_end FROM unclaimed_purchases WHERE token_hash = ? AND claimed_org_id IS NULL"
    )
    .get(hash(token)) as UnclaimedPurchase | undefined;
  return row ?? null;
}

/** Marks the purchase as used by this team. Returns it once; null after that. */
export function takeUnclaimedPurchase(db: DatabaseSync, token: string, orgId: string): UnclaimedPurchase | null {
  const row = peekUnclaimedPurchase(db, token);
  if (!row) return null;
  const res = db
    .prepare("UPDATE unclaimed_purchases SET claimed_org_id = ?, claimed_at = ? WHERE id = ? AND claimed_org_id IS NULL")
    .run(orgId, nowText(), row.id) as { changes?: number | bigint };
  return Number(res?.changes || 0) > 0 ? row : null;
}
