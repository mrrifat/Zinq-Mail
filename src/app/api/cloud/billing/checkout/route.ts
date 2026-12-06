import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { createCreemCheckoutSession } from "@/lib/cloud/creem";

const checkoutSchema = z.object({
  planId: z.enum(["solo", "team", "business", "scale", "enterprise"]),
  billing: z.enum(["yearly", "monthly"]).default("yearly"),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const parsed = checkoutSchema.parse(await req.json());
    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
    ).replace(/\/+$/, "");

    const session = await createCreemCheckoutSession({
      orgId: user.org_id || "org-default",
      planId: parsed.planId,
      billing: parsed.billing,
      customerEmail: user.email,
      successUrl: `${baseUrl}/admin?billing=success`,
    });

    return NextResponse.json(session);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Checkout creation failed" },
      { status: 400 }
    );
  }
}
