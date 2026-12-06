import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { recordAuditEvent } from "../../../ee/src/audit";
import { ZINQ_PLANS, type PlanId } from "./plans";

export type BillingCycle = "yearly" | "monthly";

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
      getCreemProductId(planId, "monthly") === productId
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

  const res = await fetch(`${getCreemApiBase()}/v1/checkouts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      product_id: productId,
      success_url: input.successUrl,
      customer: { email: input.customerEmail },
      metadata: {
        orgId: input.orgId,
        planId: input.planId,
        billing: input.billing,
      },
    }),
  });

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
  eventType?: string;
  type?: string;
  object?: {
    id?: string;
    customer?: string | { id?: string; email?: string };
    product?: string | { id?: string };
    subscription?: string | { id?: string };
    metadata?: { orgId?: string; planId?: string; billing?: string };
  };
}

export function handleCreemWebhookEvent(
  db: DatabaseSync,
  payload: CreemWebhookPayload
): { handled: boolean; eventType: string; orgId?: string } {
  const eventType = (payload.eventType || payload.type || "").toLowerCase();
  const obj = payload.object || {};
  const orgId = obj.metadata?.orgId;
  if (!orgId) {
    return { handled: false, eventType };
  }

  const customerId =
    typeof obj.customer === "string" ? obj.customer : obj.customer?.id || "";
  const subscriptionId =
    typeof obj.subscription === "string"
      ? obj.subscription
      : obj.subscription?.id || obj.id || "";
  const productId =
    typeof obj.product === "string" ? obj.product : obj.product?.id || "";

  if (
    eventType === "checkout.completed" ||
    eventType === "subscription.active" ||
    eventType === "subscription.paid"
  ) {
    const metaPlan = obj.metadata?.planId as PlanId | undefined;
    const resolvedPlan =
      (metaPlan && ZINQ_PLANS[metaPlan] ? metaPlan : null) ||
      (productId ? resolvePlanFromCreemProduct(productId) : null) ||
      "business";
    const planDef = ZINQ_PLANS[resolvedPlan];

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
      customerId,
      customerId,
      subscriptionId,
      subscriptionId,
      orgId
    );

    recordAuditEvent(db, {
      orgId,
      action: "billing.creem.activated",
      target: planDef.id,
      metadata: { eventType, subscriptionId, customerId },
    });
    return { handled: true, eventType, orgId };
  }

  if (
    eventType === "subscription.canceled" ||
    eventType === "subscription.expired"
  ) {
    db.prepare(
      "UPDATE organisations SET billing_status = 'canceled' WHERE id = ?"
    ).run(orgId);
    recordAuditEvent(db, {
      orgId,
      action: "billing.creem.canceled",
      target: orgId,
      metadata: { eventType, subscriptionId },
    });
    return { handled: true, eventType, orgId };
  }

  if (eventType === "subscription.past_due") {
    db.prepare(
      "UPDATE organisations SET billing_status = 'past_due' WHERE id = ?"
    ).run(orgId);
    recordAuditEvent(db, {
      orgId,
      action: "billing.creem.past_due",
      target: orgId,
      metadata: { eventType, subscriptionId },
    });
    return { handled: true, eventType, orgId };
  }

  return { handled: false, eventType, orgId };
}
