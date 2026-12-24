import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { canManageBilling } from "@/lib/roles";
import { getDb } from "@/lib/db";
import { claimPurchase } from "@/lib/cloud/creem";
import { sendClaimedPlanNotice } from "@/lib/billing/notices";
import { peekUnclaimedPurchase } from "@/lib/cloud/unclaimed";
import { ZINQ_PLANS, type PlanId } from "@/lib/cloud/plans";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { FREE_ORG_ID } from "@/lib/free/constants";

export const dynamic = "force-dynamic";

/** Is this "finish setting up" link still open, and for which plan? */
export async function GET(req: NextRequest) {
  const rl = checkRateLimit(`claim-peek:${getClientIp(req.headers)}`, 20, 60_000);
  if (!rl.allowed) return NextResponse.json({ valid: false }, { status: 429 });
  const token = req.nextUrl.searchParams.get("token") || "";
  const p = peekUnclaimedPurchase(getDb(), token);
  if (!p) return NextResponse.json({ valid: false });
  return NextResponse.json({ valid: true, planId: p.plan_id, planName: ZINQ_PLANS[p.plan_id as PlanId]?.name || "" });
}

const schema = z.object({ token: z.string().min(10).max(200) });

/** A signed-in owner attaches a purchase made without a Zinq account to their team. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const orgId = user.org_id;
  if (!orgId || orgId === FREE_ORG_ID || orgId === "org-default" || !canManageBilling(user.role)) {
    return NextResponse.json(
      { error: "Only a team owner can add this purchase. Create a new team with this link instead." },
      { status: 403 }
    );
  }
  const rl = checkRateLimit(`claim:${user.id}`, 10, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many tries. Wait a minute." }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid link" }, { status: 400 });

  const db = getDb();
  const org = db
    .prepare("SELECT billing_status, creem_subscription_id FROM organisations WHERE id = ?")
    .get(orgId) as { billing_status: string | null; creem_subscription_id: string | null } | undefined;
  if (org?.creem_subscription_id && (org.billing_status || "").toLowerCase() === "active") {
    return NextResponse.json(
      { error: "Your team already has a paid plan. Contact support@zinqmail.com so we can sort out the second payment." },
      { status: 409 }
    );
  }
  const plan = claimPurchase(db, orgId, parsed.data.token);
  if (!plan) {
    return NextResponse.json({ error: "This setup link has already been used or is not valid." }, { status: 404 });
  }
  auditAdminAction(db, user, req.headers, "billing.purchase_added", plan);
  void sendClaimedPlanNotice(db, orgId, plan).catch((err) => console.error("[billing-notice] plan email failed", err));
  return NextResponse.json({ ok: true, planId: plan });
}
