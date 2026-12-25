import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { evaluateOrgUsageAlerts } from "@/lib/cloud/billing-alerts";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const result = evaluateOrgUsageAlerts(orgId);
  return NextResponse.json({ alerts: result.alerts });
}

const ackSchema = z.object({
  id: z.string().min(1),
});

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || (user.role !== "owner" && user.role !== "admin")) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = ackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  }

  const db = getDb();
  db.prepare(
    "UPDATE billing_alerts SET acknowledged = 1 WHERE id = ? AND org_id = ?"
  ).run(parsed.data.id, user.org_id || "org-default");

  return NextResponse.json({ ok: true });
}
