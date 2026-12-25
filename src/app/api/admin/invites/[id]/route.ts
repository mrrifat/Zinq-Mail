import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import {
  ensureInviteTables,
  generateInviteToken,
  sendInviteEmail,
  type InviteRecord,
} from "@/lib/admin/invites";
import { companyEmailLogoUrl } from "@/lib/branding";
import { getErrorT } from "@/lib/i18n-errors";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const orgId = actor.org_id || "org-default";
  const db = getDb();
  ensureInviteTables(db);

  const invite = db
    .prepare(
      `SELECT id, org_id, domain_id, email, name, role, personal_email, quota_bytes,
              invited_by, expires_at, accepted_at, revoked_at, created_at
       FROM org_invites
       WHERE id = ? AND org_id = ?`
    )
    .get(id, orgId) as InviteRecord | undefined;

  if (!invite || invite.accepted_at || invite.revoked_at) {
    return NextResponse.json({ error: tErr("inviteNotFound") }, { status: 404 });
  }

  const { rawToken, tokenHash } = generateInviteToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    "UPDATE org_invites SET token_hash = ?, expires_at = ? WHERE id = ? AND org_id = ?"
  ).run(tokenHash, expiresAt, id, orgId);

  const org = db
    .prepare("SELECT name FROM organisations WHERE id = ?")
    .get(orgId) as { name?: string } | undefined;

  const origin =
    process.env.ZINQ_WEBMAIL_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    req.nextUrl.origin;
  const inviteUrl = `${origin.replace(/\/+$/, "")}/invite/${rawToken}`;

  const mailRes = await sendInviteEmail({
    personalEmail: invite.personal_email,
    recipientName: invite.name,
    mailboxEmail: invite.email,
    orgName: org?.name || "your organisation",
    inviterName: actor.name || actor.email,
    inviteUrl,
    brand: { name: org?.name || "", logoUrl: companyEmailLogoUrl(db, orgId, origin) },
  });

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "user.invite_resent",
    target: invite.email,
    metadata: { emailSent: mailRes.sent },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, expires_at: expiresAt, emailSent: mailRes.sent });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const orgId = actor.org_id || "org-default";
  const db = getDb();
  ensureInviteTables(db);

  const invite = db
    .prepare(
      "SELECT id, email, accepted_at, revoked_at FROM org_invites WHERE id = ? AND org_id = ?"
    )
    .get(id, orgId) as
    | { id: string; email: string; accepted_at: string | null; revoked_at: string | null }
    | undefined;

  if (!invite || invite.accepted_at || invite.revoked_at) {
    return NextResponse.json({ error: tErr("inviteNotFound") }, { status: 404 });
  }

  db.prepare(
    "UPDATE org_invites SET revoked_at = datetime('now') WHERE id = ? AND org_id = ?"
  ).run(id, orgId);

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "user.invite_cancelled",
    target: invite.email,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
