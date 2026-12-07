import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  createCreemCheckoutSession,
  getCreemProductId,
  upgradeCreemSubscription,
} from "@/lib/cloud/creem";
import { getOrgUsageSummary, ZINQ_PLANS } from "@/lib/cloud/plans";
import { cleanAffiliateCode, getOrgReferral, REF_COOKIE } from "@/lib/cloud/affiliate";

const checkoutSchema = z.object({
  planId: z.enum(["solo", "team", "business", "scale"]),
  billing: z.enum(["yearly", "monthly"]).default("yearly"),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: "Only admins can change the plan" }, { status: 403 });
  }

  const parsed = checkoutSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a plan" }, { status: 400 });
  }
  const { planId, billing } = parsed.data;
  const orgId = user.org_id || "org-default";
  const db = getDb();

  // Don't let a team pick a band smaller than what they already use.
  const usage = getOrgUsageSummary(db, orgId);
  const target = ZINQ_PLANS[planId];
  if (usage && target.maxMailboxes > 0 && usage.mailboxCount > target.maxMailboxes) {
    return NextResponse.json(
      {
        error: `You have ${usage.mailboxCount} mailboxes; ${target.name} allows ${target.maxMailboxes}. Remove some or pick a bigger plan.`,
      },
      { status: 400 }
    );
  }

  const org = db
    .prepare("SELECT billing_status, creem_subscription_id FROM organisations WHERE id = ?")
    .get(orgId) as { billing_status: string | null; creem_subscription_id: string | null } | undefined;

  try {
    // Already subscribed: change the plan on the same subscription instead of starting a second one.
    if (org?.creem_subscription_id && ["active", "past_due"].includes((org.billing_status || "").toLowerCase())) {
      const productId = getCreemProductId(planId, billing);
      if (!productId) throw new Error(`Plan ${planId} (${billing}) is not available yet`);
      await upgradeCreemSubscription(org.creem_subscription_id, productId);
      return NextResponse.json({ changed: true });
    }

    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    const session = await createCreemCheckoutSession({
      orgId,
      planId,
      billing,
      customerEmail: user.email,
      successUrl: `${baseUrl}/admin?billing=success`,
      // The affiliate saved at sign-up wins; otherwise a link clicked since.
      affiliateCode: getOrgReferral(orgId) || cleanAffiliateCode(req.cookies.get(REF_COOKIE)?.value),
    });
    return NextResponse.json(session);
  } catch (err) {
    console.error("[Zinq Billing] checkout failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Checkout creation failed" },
      { status: 502 }
    );
  }
}
