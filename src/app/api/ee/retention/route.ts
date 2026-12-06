import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { recordAuditEvent } from "@ee/audit";
import {
  exportLegalHoldMessages,
  saveRetentionPolicy,
} from "@ee/retention";

const retentionSchema = z.object({
  retainDays: z.number().int().min(1).max(36500),
  legalHoldEnabled: z.boolean(),
  legalHoldEmails: z.array(z.string().email()).default([]),
});

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.retentionHold) {
    return NextResponse.json(
      { error: "Enterprise license required" },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const email = searchParams.get("email") || undefined;
  const db = getDb();
  const messages = exportLegalHoldMessages(db, orgId, email);

  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "retention.export",
    target: email || "all",
    metadata: { count: messages.length },
    ip: getClientIp(req.headers),
  });

  return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), messages }, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="zinq-legal-hold-${orgId}.json"`,
    },
  });
}

export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.retentionHold) {
    return NextResponse.json(
      { error: "Enterprise license required" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = retentionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid retention policy" },
      { status: 400 }
    );
  }

  const db = getDb();
  const policy = saveRetentionPolicy(db, orgId, parsed.data);

  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "retention.updated",
    target: orgId,
    metadata: parsed.data,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ policy });
}
