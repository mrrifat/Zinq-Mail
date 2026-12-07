import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { canManageBilling } from "@/lib/roles";
import { getDb } from "@/lib/db";
import { createCreemPortalLink } from "@/lib/cloud/creem";

/** Creem customer portal: invoices, payment method, cancel. */
export async function POST() {
  const user = await getSessionUser();
  if (!user || !canManageBilling(user.role)) {
    return NextResponse.json({ error: "Only an owner can manage billing" }, { status: 403 });
  }
  const org = getDb()
    .prepare("SELECT creem_customer_id FROM organisations WHERE id = ?")
    .get(user.org_id || "org-default") as { creem_customer_id: string | null } | undefined;
  if (!org?.creem_customer_id) {
    return NextResponse.json({ error: "No subscription yet. Choose a plan first." }, { status: 400 });
  }
  try {
    const url = await createCreemPortalLink(org.creem_customer_id);
    return NextResponse.json({ url });
  } catch (err) {
    console.error("[Zinq Billing] portal link failed:", err);
    return NextResponse.json({ error: "Could not open billing portal. Try again in a minute." }, { status: 502 });
  }
}
