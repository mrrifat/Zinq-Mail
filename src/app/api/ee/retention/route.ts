import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { recordAuditEvent } from "@ee/audit";
import {
  exportLegalHoldMessages,
  getRetentionPolicy,
  saveRetentionPolicy,
} from "@ee/retention";
import { countExpiredMail } from "@/lib/mail/retention-sweep";
import { logSecurityEvent } from "@/lib/security/events";

const retentionSchema = z.object({
  retainDays: z.number().int().min(1).max(36500),
  autoDelete: z.boolean().default(false),
  /** The owner has seen how many emails this deletes. */
  confirmed: z.boolean().default(false),
  legalHoldEnabled: z.boolean(),
  legalHoldEmails: z.array(z.string().email()).default([]),
});

const exportSchema = z.object({
  email: z.string().trim().email().max(254),
  reason: z.string().trim().min(10, "Write why you need this export (at least 10 characters).").max(500),
});

// Copying someone else's mailbox is the one exception to "nobody reads
// anyone's mail" (ROLES.md). It is kept narrow on purpose:
// - organisation owners only (not admins),
// - legal hold must be on and the mailbox must be covered by it,
// - one named mailbox at a time, never shared-inbox mail,
// - a written reason, stored in the audit log,
// - and the person sees it in their own security log.
export async function GET() {
  return NextResponse.json(
    { error: "Use POST with the mailbox and a reason." },
    { status: 405 }
  );
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "owner") {
    return NextResponse.json(
      { error: "Only an organisation owner can export someone's mailbox." },
      { status: 403 }
    );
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
  const parsed = exportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid export request" },
      { status: 400 }
    );
  }
  const email = parsed.data.email.toLowerCase();
  const reason = parsed.data.reason;

  const db = getDb();
  const policy = getRetentionPolicy(db, orgId);
  if (!policy.legal_hold_enabled) {
    return NextResponse.json(
      { error: "Turn on Legal Hold before exporting a mailbox." },
      { status: 400 }
    );
  }
  if (
    policy.legal_hold_emails.length > 0 &&
    !policy.legal_hold_emails.includes(email)
  ) {
    return NextResponse.json(
      { error: "That mailbox is not on the legal hold list." },
      { status: 400 }
    );
  }

  const target = db
    .prepare("SELECT id, email FROM users WHERE org_id = ? AND lower(email) = ?")
    .get(orgId, email) as { id: string; email: string } | undefined;
  if (!target) {
    return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
  }

  const messages = exportLegalHoldMessages(db, orgId, email);
  const ip = getClientIp(req.headers);

  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "retention.export",
    target: target.email,
    metadata: { count: messages.length, reason },
    ip,
  });
  logSecurityEvent(db, {
    orgId,
    userId: target.id,
    actorEmail: user.email,
    type: "mail.legal_export",
    detail: `${messages.length} messages. Reason: ${reason}`,
  });

  const safeName = target.email.replace(/[^a-z0-9._-]+/gi, "_");
  return new NextResponse(
    JSON.stringify(
      { exportedAt: new Date().toISOString(), mailbox: target.email, reason, messages },
      null,
      2
    ),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="zinq-legal-hold-${safeName}.json"`,
        "Cache-Control": "no-store",
      },
    }
  );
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
  const { confirmed, ...settings } = parsed.data;
  const before = getRetentionPolicy(db, orgId);
  const deletesMore =
    settings.autoDelete && (!before.auto_delete || settings.retainDays < before.retain_days);
  if (deletesMore) {
    if (user.role !== "owner") {
      return NextResponse.json({ error: "Only an owner can turn on automatic deletion or shorten it." }, { status: 403 });
    }
    if (!confirmed) {
      const affected = countExpiredMail(db, orgId, settings.retainDays);
      return NextResponse.json({ needsConfirm: true, affected }, { status: 409 });
    }
  }
  const policy = saveRetentionPolicy(db, orgId, settings);

  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "retention.updated",
    target: orgId,
    metadata: settings,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ policy });
}
