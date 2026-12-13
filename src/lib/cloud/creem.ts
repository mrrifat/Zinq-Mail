import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { recordAuditEvent } from "../../../ee/src/audit";
import { ZINQ_PLANS, type PlanId } from "./plans";
import { ensureBillingTables } from "./billing-access";
import { FREE_ORG_ID } from "../free/constants";
import { rewardReferral } from "./referrals";
import { saveUnclaimedPurchase, takeUnclaimedPurchase } from "./unclaimed";
import { findPersonalUser, getPersonalPlan, savePersonalPlan } from "../free/personal";

/**
 * yearly / monthly are Creem subscriptions. "once" is a one-time payment for
 * 12 months with no renewal: Creem offers Alipay only on one-time products.
 */
export type BillingCycle = "yearly" | "monthly" | "once";

/** How long one "once" payment lasts. */
export const ONE_TIME_TERM_DAYS = 365;

export function getCreemApiBase(): string {
  const key = process.env.CREEM_API_KEY || "";
  if (
    process.env.CREEM_TEST_MODE === "true" ||
    key.startsWith("creem_test_")
  ) {
    return "https://test-api.creem.io";
  }
  return (process.env.CREEM_API_BASE || "https://api.creem.io").replace(/\/+$/, "");
}

export function getCreemProductId(
  planId: PlanId,
  billing: BillingCycle
): string | null {
  const envKey = `CREEM_PRODUCT_${planId.toUpperCase()}_${billing.toUpperCase()}`;
  return process.env[envKey]?.trim() || null;
}

export function resolvePlanFromCreemProduct(productId: string): PlanId | null {
  const plans: PlanId[] = ["solo", "team", "business", "scale", "enterprise"];
  for (const planId of plans) {
    if (
      getCreemProductId(planId, "yearly") === productId ||
      getCreemProductId(planId, "monthly") === productId ||
      getCreemProductId(planId, "once") === productId
    ) {
      return planId;
    }
  }
  return null;
}

export async function createCreemCheckoutSession(input: {
  orgId: string;
  planId: PlanId;
  billing: BillingCycle;
  customerEmail: string;
  successUrl: string;
  /** Creem affiliate code to credit. A bad code is dropped, never blocks payment. */
  affiliateCode?: string | null;
}): Promise<{ checkoutUrl: string; checkoutId: string }> {
  const apiKey = process.env.CREEM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("CREEM_API_KEY is not configured");
  }
  const productId = getCreemProductId(input.planId, input.billing);
  if (!productId) {
    throw new Error(
      `Creem product ID not configured for ${input.planId} (${input.billing})`
    );
  }

  const send = (affiliateCode: string | null) =>
    fetch(`${getCreemApiBase()}/v1/checkouts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        product_id: productId,
        success_url: input.successUrl,
        request_id: `${input.orgId}:${input.planId}:${input.billing}:${Date.now()}`,
        customer: { email: input.customerEmail },
        ...(affiliateCode ? { affiliate_code: affiliateCode } : {}),
        metadata: {
          orgId: input.orgId,
          planId: input.planId,
          billing: input.billing,
          ...(affiliateCode ? { affiliateCode } : {}),
        },
      }),
    });

  const affiliateCode = input.affiliateCode || null;
  let res = await send(affiliateCode);
  // Creem answers 400 for an unknown or inactive affiliate code. The customer
  // should still be able to pay, so try once more without it.
  if (res.status === 400 && affiliateCode) {
    console.warn(`[Zinq Billing] Creem refused affiliate code ${affiliateCode}; checking out without it`);
    res = await send(null);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "Creem API error");
    throw new Error(`Creem checkout failed (${res.status}): ${text.slice(0, 160)}`);
  }

  const data = (await res.json()) as {
    id?: string;
    checkout_url?: string;
  };
  if (!data.checkout_url) {
    throw new Error("Creem response missing checkout_url");
  }
  return {
    checkoutId: data.id || "",
    checkoutUrl: data.checkout_url,
  };
}

export function verifyCreemWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret = process.env.CREEM_WEBHOOK_SECRET || ""
): boolean {
  if (!secret || !signatureHeader) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");
  const actual = signatureHeader.trim().toLowerCase();
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(expected, "utf8"),
    Buffer.from(actual, "utf8")
  );
}

export interface CreemWebhookPayload {
  id?: string;
  eventType?: string;
  type?: string;
  created_at?: number | string;
  object?: CreemObject;
}

type Ref = string | { id?: string; email?: string; product?: string | { id?: string } } | null;

interface CreemObject {
  id?: string;
  object?: string;
  status?: string;
  customer?: Ref;
  product?: Ref;
  subscription?: Ref & {
    id?: string;
    status?: string;
    current_period_end_date?: string;
    metadata?: Record<string, unknown>;
  };
  metadata?: { orgId?: string; planId?: string; billing?: string; [k: string]: unknown };
  current_period_end_date?: string;
  canceled_at?: string | null;
}

function refId(ref: Ref | undefined): string {
  if (!ref) return "";
  return typeof ref === "string" ? ref : ref.id || "";
}

function nowText(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

/** Find the organisation an event belongs to: metadata first, then stored Creem ids. */
function resolveOrgId(db: DatabaseSync, obj: CreemObject, subscriptionId: string, customerId: string): string | null {
  const sub = typeof obj.subscription === "object" ? obj.subscription : null;
  const metaOrg =
    (obj.metadata?.orgId as string | undefined) ||
    (sub?.metadata?.orgId as string | undefined);
  if (metaOrg) return metaOrg;
  if (subscriptionId) {
    const row = db
      .prepare("SELECT id FROM organisations WHERE creem_subscription_id = ?")
      .get(subscriptionId) as { id: string } | undefined;
    if (row) return row.id;
  }
  if (customerId) {
    const row = db
      .prepare("SELECT id FROM organisations WHERE creem_customer_id = ?")
      .get(customerId) as { id: string } | undefined;
    if (row) return row.id;
  }
  return null;
}

function saveOrgBilling(
  db: DatabaseSync,
  orgId: string,
  fields: { billingCycle?: string | null; periodEnd?: string | null; cancelAtPeriodEnd?: boolean; eventType: string }
) {
  ensureBillingTables(db);
  const existing = db.prepare("SELECT org_id FROM org_billing WHERE org_id = ?").get(orgId);
  if (!existing) {
    db.prepare(
      "INSERT INTO org_billing (org_id, billing_cycle, current_period_end, cancel_at_period_end, last_event_type, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(orgId, fields.billingCycle ?? null, fields.periodEnd ?? null, fields.cancelAtPeriodEnd ? 1 : 0, fields.eventType, nowText());
    return;
  }
  db.prepare(
    `UPDATE org_billing SET
       billing_cycle = COALESCE(?, billing_cycle),
       current_period_end = COALESCE(?, current_period_end),
       cancel_at_period_end = ?,
       last_event_type = ?,
       updated_at = ?
     WHERE org_id = ?`
  ).run(
    fields.billingCycle ?? null,
    fields.periodEnd ?? null,
    fields.cancelAtPeriodEnd ? 1 : 0,
    fields.eventType,
    nowText(),
    orgId
  );
}

function oneTimePeriodEnd(db: DatabaseSync, orgId: string): string {
  const row = db
    .prepare("SELECT billing_cycle, current_period_end FROM org_billing WHERE org_id = ?")
    .get(orgId) as { billing_cycle: string | null; current_period_end: string | null } | undefined;
  let start = Date.now();
  if (row?.billing_cycle === "once" && row.current_period_end) {
    const end = new Date(row.current_period_end.replace(" ", "T") + "Z").getTime();
    if (Number.isFinite(end) && end > start) start = end;
  }
  return new Date(start + ONE_TIME_TERM_DAYS * 86400000).toISOString().slice(0, 19).replace("T", " ");
}

function cycleForProduct(productId: string): BillingCycle | null {
  const plans: PlanId[] = ["solo", "team", "business", "scale", "enterprise"];
  for (const p of plans) {
    if (getCreemProductId(p, "yearly") === productId) return "yearly";
    if (getCreemProductId(p, "monthly") === productId) return "monthly";
    if (getCreemProductId(p, "once") === productId) return "once";
  }
  return null;
}

function customerEmail(obj: CreemObject): string {
  const sub = typeof obj.subscription === "object" ? obj.subscription : null;
  for (const ref of [obj.customer, (sub as { customer?: Ref } | null)?.customer]) {
    if (ref && typeof ref === "object" && typeof ref.email === "string") return ref.email;
  }
  return "";
}

/** Switches a team onto a paid plan from a Creem payment. */
function applyTeamPlan(
  db: DatabaseSync,
  orgId: string,
  p: {
    planId: PlanId;
    cycle: string | null;
    customerId: string;
    subscriptionId: string;
    periodEnd: string | null;
    stillCanceling: boolean;
    eventType: string;
  }
): { activated: boolean; planId: PlanId } {
  const planDef = ZINQ_PLANS[p.planId];
  const before = db.prepare("SELECT plan_id, billing_status FROM organisations WHERE id = ?").get(orgId) as
    | { plan_id: string; billing_status: string | null }
    | undefined;
  const activated = p.eventType !== "subscription.trialing" && (before?.billing_status !== "active" || before.plan_id !== p.planId);
  db.prepare(
    `UPDATE organisations
     SET plan_id = ?, billing_status = 'active',
         pooled_quota_bytes = ?, max_mailboxes = ?, max_domains = ?,
         creem_customer_id = CASE WHEN ? != '' THEN ? ELSE creem_customer_id END,
         creem_subscription_id = CASE WHEN ? != '' THEN ? ELSE creem_subscription_id END
     WHERE id = ?`
  ).run(
    planDef.id,
    planDef.pooledStorageBytes,
    planDef.maxMailboxes,
    planDef.maxDomains,
    p.customerId,
    p.customerId,
    p.subscriptionId,
    p.subscriptionId,
    orgId
  );
  const once = p.cycle === "once" && !p.subscriptionId;
  saveOrgBilling(db, orgId, {
    billingCycle: p.cycle,
    // A one-time payment has no Creem period: it buys 12 months from today,
    // or from the end of a one-time year that is still running.
    periodEnd: once ? oneTimePeriodEnd(db, orgId) : p.periodEnd,
    cancelAtPeriodEnd: once ? true : p.stillCanceling,
    eventType: p.eventType,
  });
  recordAuditEvent(db, {
    orgId,
    action: "billing.creem.activated",
    target: planDef.id,
    metadata: { eventType: p.eventType, subscriptionId: p.subscriptionId, customerId: p.customerId },
  });
  return { activated, planId: planDef.id };
}

/**
 * Attaches a purchase made without a Zinq account to a team, using the
 * secret from the "finish setting up" email. Returns the plan, or null.
 */
export function claimPurchase(db: DatabaseSync, orgId: string, token: string): PlanId | null {
  const purchase = takeUnclaimedPurchase(db, token, orgId);
  if (!purchase) return null;
  applyTeamPlan(db, orgId, {
    planId: purchase.plan_id as PlanId,
    cycle: purchase.cycle,
    customerId: purchase.customer_id || "",
    subscriptionId: purchase.subscription_id || "",
    periodEnd: purchase.period_end,
    stillCanceling: false,
    eventType: "claim",
  });
  return purchase.plan_id as PlanId;
}

/**
 * Applies a Creem webhook event. Idempotent on the event id.
 * Access: checkout.completed / subscription.active / .paid / .update grant the
 * plan; .scheduled_cancel keeps access until period end; .canceled / .expired
 * end it; .past_due / .unpaid flag payment trouble.
 */
export function handleCreemWebhookEvent(
  db: DatabaseSync,
  payload: CreemWebhookPayload
): { handled: boolean; eventType: string; orgId?: string; userId?: string; personalActivated?: boolean; orgActivated?: boolean; orgPlanId?: PlanId; duplicate?: boolean } {
  const eventType = (payload.eventType || payload.type || "").toLowerCase();
  const obj: CreemObject = payload.object || {};

  ensureBillingTables(db);
  if (payload.id) {
    const seen = db.prepare("SELECT id FROM creem_events WHERE id = ?").get(payload.id);
    if (seen) return { handled: true, eventType, duplicate: true };
  }

  const isSubscriptionObject = (obj.object || "").toLowerCase() === "subscription" || eventType.startsWith("subscription.");
  const sub = typeof obj.subscription === "object" ? obj.subscription : null;
  const subscriptionId = isSubscriptionObject ? obj.id || refId(obj.subscription) : refId(obj.subscription);
  const customerId = refId(obj.customer);
  const productId = refId(obj.product);
  const periodEnd = (obj.current_period_end_date || sub?.current_period_end_date || "").slice(0, 19).replace("T", " ") || null;

  const markSeen = () => {
    if (payload.id) {
      db.prepare("INSERT INTO creem_events (id, event_type, received_at) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING").run(
        payload.id,
        eventType,
        nowText()
      );
    }
  };

  // Zinq Personal ($2/month) belongs to one person, not an organization.
  // Checked first, so a Personal payment can never upgrade the shared Free org.
  const personal = handlePersonalEvent(db, eventType, obj, { subscriptionId, customerId, productId, periodEnd });
  if (personal) {
    markSeen();
    return { handled: personal.handled, eventType, userId: personal.userId, personalActivated: personal.activated };
  }

  const orgId = resolveOrgId(db, obj, subscriptionId, customerId);
  if (!orgId) {
    // Paid without a Zinq account (e.g. a shared Creem checkout link): keep the
    // purchase and email the buyer a link to finish setting up.
    const plan = productId ? resolvePlanFromCreemProduct(productId) : null;
    if (plan && (eventType === "checkout.completed" || eventType === "subscription.paid")) {
      const email = customerEmail(obj);
      saveUnclaimedPurchase(db, {
        planId: plan,
        cycle: cycleForProduct(productId),
        customerId,
        subscriptionId,
        customerEmail: email,
        periodEnd,
      });
      markSeen();
      return { handled: true, eventType };
    }
    return { handled: false, eventType };
  }
  if (orgId === FREE_ORG_ID) {
    return { handled: false, eventType };
  }

  const grant = [
    "checkout.completed",
    "subscription.active",
    "subscription.paid",
    "subscription.update",
    "subscription.trialing",
  ];

  if (grant.includes(eventType)) {
    const metaPlan = obj.metadata?.planId as PlanId | undefined;
    const activation = applyTeamPlan(db, orgId, {
      planId:
        (productId ? resolvePlanFromCreemProduct(productId) : null) ||
        (metaPlan && ZINQ_PLANS[metaPlan] ? metaPlan : null) ||
        "business",
      cycle: (productId && cycleForProduct(productId)) || (obj.metadata?.billing as string) || null,
      customerId,
      subscriptionId,
      periodEnd,
      stillCanceling: (obj.status || sub?.status || "").toLowerCase() === "scheduled_cancel",
      eventType,
    });
    // A real payment (not a trial start or plan edit) earns the referrer a free month.
    if (eventType === "checkout.completed" || eventType === "subscription.paid") {
      rewardReferral(db, orgId);
    }
    markSeen();
    return { handled: true, eventType, orgId, orgActivated: activation.activated, orgPlanId: activation.planId };
  }

  if (eventType === "subscription.scheduled_cancel") {
    saveOrgBilling(db, orgId, { periodEnd, cancelAtPeriodEnd: true, eventType });
    recordAuditEvent(db, { orgId, action: "billing.creem.cancel_scheduled", target: orgId, metadata: { subscriptionId, periodEnd } });
    markSeen();
    return { handled: true, eventType, orgId };
  }

  if (eventType === "subscription.canceled" || eventType === "subscription.expired") {
    db.prepare("UPDATE organisations SET billing_status = 'canceled' WHERE id = ?").run(orgId);
    saveOrgBilling(db, orgId, { periodEnd, cancelAtPeriodEnd: false, eventType });
    recordAuditEvent(db, { orgId, action: "billing.creem.canceled", target: orgId, metadata: { eventType, subscriptionId } });
    markSeen();
    return { handled: true, eventType, orgId };
  }

  if (eventType === "subscription.past_due" || eventType === "subscription.unpaid") {
    db.prepare("UPDATE organisations SET billing_status = ? WHERE id = ?").run(
      eventType === "subscription.unpaid" ? "unpaid" : "past_due",
      orgId
    );
    recordAuditEvent(db, { orgId, action: `billing.creem.${eventType.split(".")[1]}`, target: orgId, metadata: { subscriptionId } });
    markSeen();
    return { handled: true, eventType, orgId };
  }

  if (eventType === "subscription.paused") {
    db.prepare("UPDATE organisations SET billing_status = 'paused' WHERE id = ?").run(orgId);
    markSeen();
    return { handled: true, eventType, orgId };
  }

  if (eventType === "refund.created" || eventType === "dispute.created") {
    recordAuditEvent(db, { orgId, action: `billing.creem.${eventType.replace(".", "_")}`, target: orgId, metadata: { subscriptionId, customerId } });
    markSeen();
    return { handled: true, eventType, orgId };
  }

  markSeen();
  return { handled: false, eventType, orgId };
}

export function getPersonalProductId(): string | null {
  return process.env.CREEM_PRODUCT_PERSONAL_MONTHLY?.trim() || null;
}

/** Returns null when the event is not about Zinq Personal. */
function handlePersonalEvent(
  db: DatabaseSync,
  eventType: string,
  obj: CreemObject,
  ids: { subscriptionId: string; customerId: string; productId: string; periodEnd: string | null }
): { handled: boolean; userId?: string; activated?: boolean } | null {
  const sub = typeof obj.subscription === "object" ? obj.subscription : null;
  const meta = { ...(sub?.metadata || {}), ...(obj.metadata || {}) } as Record<string, unknown>;
  const personalProduct = getPersonalProductId();
  const isPersonal =
    meta.kind === "personal" || Boolean(personalProduct && ids.productId === personalProduct);
  const userId = findPersonalUser(db, {
    metaUserId: isPersonal ? (meta.userId as string | undefined) : null,
    subscriptionId: ids.subscriptionId,
    customerId: isPersonal ? ids.customerId : undefined,
  });
  if (!isPersonal && !userId) return null;
  if (!userId) return { handled: false };

  const grant = ["checkout.completed", "subscription.active", "subscription.paid", "subscription.update", "subscription.trialing"];
  if (grant.includes(eventType)) {
    const scheduled = (obj.status || sub?.status || "").toLowerCase() === "scheduled_cancel";
    const firstActivation = getPersonalPlan(db, userId)?.status !== "active";
    savePersonalPlan(db, userId, {
      status: "active",
      customerId: ids.customerId || null,
      subscriptionId: ids.subscriptionId || null,
      periodEnd: ids.periodEnd,
      cancelAtPeriodEnd: scheduled,
    });
    return { handled: true, userId, activated: firstActivation };
  }
  if (eventType === "subscription.scheduled_cancel") {
    const row = getPersonalPlan(db, userId);
    savePersonalPlan(db, userId, { status: row?.status === "active" ? "active" : "inactive", periodEnd: ids.periodEnd, cancelAtPeriodEnd: true });
    return { handled: true, userId };
  }
  if (["subscription.canceled", "subscription.expired", "subscription.unpaid", "subscription.paused"].includes(eventType)) {
    savePersonalPlan(db, userId, { status: "canceled", periodEnd: ids.periodEnd });
    return { handled: true, userId };
  }
  if (eventType === "subscription.past_due") {
    // Access stays until Creem gives up; the person gets a "payment failed" email.
    return { handled: true, userId };
  }
  return { handled: false };
}

/** Creem checkout for Zinq Personal, for one Free user. */
export async function createPersonalCheckout(input: {
  userId: string;
  email: string;
  successUrl: string;
  affiliateCode?: string | null;
}): Promise<string> {
  const productId = getPersonalProductId();
  if (!productId) throw new Error("CREEM_PRODUCT_PERSONAL_MONTHLY is not configured");
  const body = (code: string | null) => ({
    product_id: productId,
    success_url: input.successUrl,
    request_id: `personal:${input.userId}:${Date.now()}`,
    customer: { email: input.email },
    ...(code ? { affiliate_code: code } : {}),
    metadata: { kind: "personal", userId: input.userId, ...(code ? { affiliateCode: code } : {}) },
  });
  let data: { checkout_url?: string };
  try {
    data = await creemPost<{ checkout_url?: string }>("/v1/checkouts", body(input.affiliateCode || null));
  } catch (err) {
    if (!input.affiliateCode) throw err;
    data = await creemPost<{ checkout_url?: string }>("/v1/checkouts", body(null));
  }
  if (!data.checkout_url) throw new Error("Creem response missing checkout_url");
  return data.checkout_url;
}

export async function creemPost<T>(path: string, body: unknown): Promise<T> {
  const apiKey = process.env.CREEM_API_KEY?.trim();
  if (!apiKey) throw new Error("CREEM_API_KEY is not configured");
  const res = await fetch(`${getCreemApiBase()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Creem ${path} failed (${res.status}): ${text.slice(0, 160)}`);
  }
  return (await res.json()) as T;
}

/** Link to Creem's customer portal: invoices, card, cancel. */
export async function createCreemPortalLink(customerId: string): Promise<string> {
  const data = await creemPost<{ customer_portal_link?: string }>("/v1/customers/billing", {
    customer_id: customerId,
  });
  if (!data.customer_portal_link) throw new Error("Creem response missing customer_portal_link");
  return data.customer_portal_link;
}

/** Move an existing subscription to another plan/cycle, charging the prorated difference now. */
export async function upgradeCreemSubscription(subscriptionId: string, productId: string): Promise<void> {
  await creemPost(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}/upgrade`, {
    product_id: productId,
    update_behavior: "proration-charge-immediately",
  });
}

/** Cancel a subscription now, so nothing more is charged (account or org deletion). */
export async function cancelCreemSubscription(subscriptionId: string): Promise<void> {
  await creemPost(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {});
}
