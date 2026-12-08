import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { evaluateOrgUsageAlerts } from "@/lib/cloud/billing-alerts";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const result = evaluateOrgUsageAlerts(orgId);
  return NextResponse.json({ alerts: result.alerts });
}

const ackSchema = z.object({
  id: z.string().min(1),
});

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || (user.role !== "owner" && user.role !== "admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = ackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const db = getDb();
  db.prepare(
    "UPDATE billing_alerts SET acknowledged = 1 WHERE id = ? AND org_id = ?"
  ).run(parsed.data.id, user.org_id || "org-default");

  return NextResponse.json({ ok: true });
}
