import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { cleanAffiliateCode, REF_COOKIE } from "@/lib/cloud/affiliate";
import { createCreemPortalLink, createPersonalCheckout, getPersonalProductId } from "@/lib/cloud/creem";
import {
  getIndividualTier,
  getPersonalPlan,
  listPersonalAliases,
  personalCheckoutSuccessUrl,
  PERSONAL_PRICE_MONTHLY_USD,
  TIER_LIMITS,
} from "@/lib/free/personal";

/** Zinq Personal ($2/month) status for the signed-in Free user. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDb();
  const tier = getIndividualTier(db, user);
  if (!tier) return NextResponse.json({ tier: null });
  const plan = getPersonalPlan(db, user.id);
  return NextResponse.json({
    tier,
    priceMonthlyUsd: PERSONAL_PRICE_MONTHLY_USD,
    limits: TIER_LIMITS,
    periodEnd: plan?.current_period_end ?? null,
    cancelAtPeriodEnd: Boolean(plan?.cancel_at_period_end),
    canManage: Boolean(plan?.creem_customer_id),
    aliases: listPersonalAliases(db, user.email),
    checkoutReady: Boolean(process.env.CREEM_API_KEY && getPersonalProductId()),
  });
}

/** { action: "checkout" } starts payment; { action: "portal" } opens invoices/card/cancel. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDb();
  const tier = getIndividualTier(db, user);
  if (!tier) {
    return NextResponse.json({ error: "Zinq Personal is for free-address accounts." }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  try {
    if (body.action === "portal") {
      const plan = getPersonalPlan(db, user.id);
      if (!plan?.creem_customer_id) {
        return NextResponse.json({ error: "No subscription yet." }, { status: 400 });
      }
      return NextResponse.json({ url: await createCreemPortalLink(plan.creem_customer_id) });
    }
    if (tier === "personal") {
      return NextResponse.json({ error: "You already have Zinq Personal." }, { status: 409 });
    }
    const origin = req.headers.get("origin") || new URL(req.url).origin;
    const url = await createPersonalCheckout({
      userId: user.id,
      email: user.email,
      successUrl: personalCheckoutSuccessUrl(origin),
      affiliateCode: cleanAffiliateCode(req.cookies.get(REF_COOKIE)?.value),
    });
    return NextResponse.json({ url });
  } catch (err) {
    console.error("[Zinq Personal]", err);
    return NextResponse.json({ error: "Payment is not available right now. Please try again later." }, { status: 503 });
  }
}
