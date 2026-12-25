import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import { getOrgDeliverabilityReport } from "@/lib/cloud/deliverability";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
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
