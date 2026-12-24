import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { canManageBilling } from "@/lib/roles";
import { getDb } from "@/lib/db";
import {
  createCreemCheckoutSession,
  getCreemProductId,
  upgradeCreemSubscription,
} from "@/lib/cloud/creem";
import { getOrgUsageSummary, ZINQ_PLANS } from "@/lib/cloud/plans";
import { getOrgBillingAccess } from "@/lib/cloud/billing-access";
import { cleanAffiliateCode, getOrgReferral, REF_COOKIE } from "@/lib/cloud/affiliate";
import { getOrgContact } from "@/lib/cloud/signup-verify";
import { findReferrerByCode } from "@/lib/cloud/referrals";

function creemAffiliateCode(db: ReturnType<typeof getDb>, code: string | null): string | null {
  if (!code || findReferrerByCode(db, code)) return null;
  return code;
}

const checkoutSchema = z.object({
  planId: z.enum(["solo", "team", "business", "scale"]),
  billing: z.enum(["yearly", "monthly", "once"]).default("yearly"),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !canManageBilling(user.role)) {
    return NextResponse.json({ error: "Only an owner can change the plan" }, { status: 403 });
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
    // A prepaid year ("once") leaves no live subscription behind, even if an
    // old canceled one is still on record.
    const prepaid = getOrgBillingAccess(db, orgId).billingCycle === "once";
    const subscribed =
      !prepaid &&
      Boolean(org?.creem_subscription_id) &&
      ["active", "past_due"].includes((org?.billing_status || "").toLowerCase());
    if (billing === "once" && subscribed) {
      return NextResponse.json(
        { error: "You have a subscription that renews on its own. Cancel it in Manage billing before paying once for a year." },
        { status: 400 }
      );
    }
    // Already subscribed: change the plan on the same subscription instead of starting a second one.
    if (subscribed && org?.creem_subscription_id) {
      const productId = getCreemProductId(planId, billing);
      if (!productId) throw new Error(`Plan ${planId} (${billing}) is not available yet`);
      await upgradeCreemSubscription(org.creem_subscription_id, productId);
      auditAdminAction(db, user, req.headers, "billing.plan_changed", planId, { billing });
      return NextResponse.json({ changed: true });
    }

    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    const session = await createCreemCheckoutSession({
      orgId,
      planId,
      billing,
      // Receipts go to the verified contact address: the new mailbox may not receive mail yet.
      customerEmail: getOrgContact(getDb(), orgId) || user.email,
      successUrl: `${baseUrl}/admin?billing=success`,
      // The affiliate saved at sign-up wins; otherwise a link clicked since.
      // Our own refer-a-team codes stay with us; only Creem partner codes go to Creem.
      affiliateCode: creemAffiliateCode(
        db,
        getOrgReferral(orgId) || cleanAffiliateCode(req.cookies.get(REF_COOKIE)?.value)
      ),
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
