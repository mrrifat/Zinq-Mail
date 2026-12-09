import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import {
  openAbuseCaseIfNew,
  resolveAbuseCase,
  scanForAbuseSignals,
} from "@/lib/cloud/abuse";
import { evaluateOrgUsageAlerts } from "@/lib/cloud/billing-alerts";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  scanForAbuseSignals();
  const billing = evaluateOrgUsageAlerts();
  const db = getDb();
  const cases = db
    .prepare("SELECT * FROM abuse_cases ORDER BY created_at DESC LIMIT 100")
    .all();

  return NextResponse.json({
    cases,
    billingAlerts: billing.alerts,
  });
}

const createSchema = z.object({
  action: z.enum(["scan", "create"]).default("scan"),
  email: z.string().email().optional(),
  reason: z.string().min(3).max(200).optional(),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
});

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:write");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (parsed.data.action === "scan") {
    const scan = scanForAbuseSignals();
    const alerts = evaluateOrgUsageAlerts();
    recordPlatformAudit(req, actor, "abuse.scan", null, { opened: scan.opened, alerts: alerts.created });
    return NextResponse.json({
      openedCases: scan.opened,
      createdAlerts: alerts.created,
    });
  }

  if (!parsed.data.email || !parsed.data.reason) {
    return NextResponse.json(
      { error: "email and reason are required" },
      { status: 400 }
    );
  }

  const db = getDb();
  const targetUser = db
    .prepare("SELECT id, org_id FROM users WHERE email = ?")
    .get(parsed.data.email.toLowerCase()) as
    | { id: string; org_id: string }
    | undefined;

  const created = openAbuseCaseIfNew({
    orgId: targetUser?.org_id || "",
    userId: targetUser?.id || "",
    email: parsed.data.email,
    reason: parsed.data.reason,
    severity: parsed.data.severity,
  });

  recordPlatformAudit(req, actor, "abuse.case_opened", parsed.data.email.toLowerCase(), { reason: parsed.data.reason, severity: parsed.data.severity });
  return NextResponse.json(created, { status: 201 });
}

const patchSchema = z.object({
  caseId: z.string().min(1),
  action: z.enum(["investigating", "resolve", "suspend", "unsuspend"]),
});

export async function PATCH(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:write");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }
  const admin = actor.user;

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const updated = resolveAbuseCase(
    parsed.data.caseId,
    parsed.data.action,
    admin.email
  );
  if (!updated) {
    return NextResponse.json({ error: "Case not found" }, { status: 404 });
  }

  recordPlatformAudit(req, actor, "abuse.case_" + parsed.data.action, parsed.data.caseId);
  return NextResponse.json({ case: updated });
}
