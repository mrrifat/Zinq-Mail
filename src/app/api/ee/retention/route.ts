import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { recordAuditEvent } from "@ee/audit";
import {
  getRetentionPolicy,
  liftLegalHold,
  saveRetentionPolicy,
} from "@ee/retention";
import { countExpiredMail } from "@/lib/mail/retention-sweep";
import { LEGAL_EXPORT_PURPOSE } from "@/lib/mail/mailbox-export";
import { logSecurityEvent } from "@/lib/security/events";
import { signFlowToken } from "@/lib/security/login-flow";
import { getErrorT } from "@/lib/i18n-errors";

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
  const tErr = await getErrorT();
  return NextResponse.json(
    { error: tErr("usePostWithTheMailboxAnd") },
    { status: 405 }
  );
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (user.role !== "owner") {
    return NextResponse.json(
      { error: tErr("onlyAnOrganisationOwnerCanExport") },
      { status: 403 }
    );
  }

  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.retentionHold) {
    return NextResponse.json(
      { error: tErr("enterpriseLicenseRequired") },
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
      { error: tErr("turnOnLegalHoldBeforeExporting") },
      { status: 400 }
    );
  }
  if (
    policy.legal_hold_emails.length > 0 &&
    !policy.legal_hold_emails.includes(email)
  ) {
    return NextResponse.json(
      { error: tErr("thatMailboxIsNotOnThe") },
      { status: 400 }
    );
  }

  const target = db
    .prepare("SELECT id, email FROM users WHERE org_id = ? AND lower(email) = ?")
    .get(orgId, email) as { id: string; email: string } | undefined;
  if (!target) {
    return NextResponse.json({ error: tErr("mailboxNotFound") }, { status: 404 });
  }

  const { count } = db
    .prepare("SELECT COUNT(*) AS count FROM messages WHERE user_id = ? AND COALESCE(shared_alias_id, '') = ''")
    .get(target.id) as { count: number | string };
  const ip = getClientIp(req.headers);

  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "retention.export",
    target: target.email,
    metadata: { count: Number(count), reason },
    ip,
  });
  logSecurityEvent(db, {
    orgId,
    userId: target.id,
    actorEmail: user.email,
    type: "mail.legal_export",
    detail: `${Number(count)} messages. Reason: ${reason}`,
  });

  // The file can be many gigabytes, so the browser downloads it from a link
  // that works for this owner only and for a few minutes.
  const ticket = await signFlowToken(LEGAL_EXPORT_PURPOSE, { actorId: user.id, orgId, targetId: target.id }, 300);
  return NextResponse.json({ count: Number(count), url: `/api/ee/retention/export?ticket=${encodeURIComponent(ticket)}` });
}

/**
 * Lifts the hold. Needs no plan: a hold outlives a smaller or ended plan, so
 * the organisation must always be able to end it.
 */
export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }
  const orgId = user.org_id || "org-default";
  const db = getDb();
  const policy = liftLegalHold(db, orgId);
  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "retention.hold_lifted",
    target: orgId,
    ip: getClientIp(req.headers),
  });
  return NextResponse.json({ policy });
}

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.retentionHold) {
    return NextResponse.json(
      { error: tErr("enterpriseLicenseRequired") },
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
      return NextResponse.json({ error: tErr("onlyAnOwnerCanTurnOn") }, { status: 403 });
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
