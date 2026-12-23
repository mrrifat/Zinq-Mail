import { NextRequest, NextResponse } from "next/server";
import { getUsageReport, USAGE_PERIODS } from "@/lib/admin/usage-report";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { canUseCompanyLook } from "@/lib/branding";
import { getDb } from "@/lib/db";

export async function GET(req: NextRequest) {
  const actor = await getSessionUser();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminRole(actor.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const orgId = actor.org_id || "org-default";
  const db = getDb();
  if (!canUseCompanyLook(db, orgId)) return NextResponse.json({ allowed: false });
  const asked = Number(req.nextUrl.searchParams.get("days"));
  const days = USAGE_PERIODS.find((d) => d === asked) || 30;
  return NextResponse.json({ allowed: true, report: getUsageReport(db, orgId, days) });
}
