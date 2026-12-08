import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import { getOrgDeliverabilityReport } from "@/lib/cloud/deliverability";

export async function GET() {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const gate = canUseCloudFeature(db, actor, "deliverability_dashboard");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, upgradeRequired: true },
      { status: 403 }
    );
  }

  const orgId = actor.org_id || "org-default";
  const report = getOrgDeliverabilityReport(db, orgId);

  return NextResponse.json({
    allowed: true,
    ...report,
  });
}
