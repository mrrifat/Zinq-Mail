import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  handleCreemWebhookEvent,
  verifyCreemWebhookSignature,
  type CreemWebhookPayload,
} from "@/lib/cloud/creem";
import { sendWebhookBillingNotice } from "@/lib/billing/notices";
import { refundRenewalForReferrals } from "@/lib/cloud/referral-refunds";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const sig = req.headers.get("creem-signature");

  if (!verifyCreemWebhookSignature(rawBody, sig)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody) as CreemWebhookPayload;
    const db = getDb();
    const res = handleCreemWebhookEvent(db, payload);
    if (!res.duplicate && res.handled) {
      const obj = payload.object || {};
      const sub = typeof obj.subscription === "object" ? obj.subscription : null;
      const isSub = (obj.object || "").toLowerCase() === "subscription" || res.eventType.startsWith("subscription.");
      await sendWebhookBillingNotice(db, res.eventType, {
        orgId: res.orgId,
        userId: res.userId,
        subscriptionId: isSub ? obj.id || sub?.id : sub?.id,
        periodEnd: obj.current_period_end_date || sub?.current_period_end_date || null,
        activated: res.personalActivated,
        planId: res.orgPlanId,
        planChange: res.orgPlanChange,
      }).catch((err) => console.error("[billing-notice] webhook email failed", err));
    }
    // A renewal by a team that earned free referral months is refunded automatically.
    if (!res.duplicate && res.handled && res.orgId && res.eventType === "subscription.paid") {
      await refundRenewalForReferrals(db, res.orgId, (payload.object || {}) as Record<string, unknown>);
    }
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook error" },
      { status: 400 }
    );
  }
}
