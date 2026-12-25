import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { canGrantRole } from "@/lib/roles";
import { mailboxLimitError } from "@/lib/cloud/storage-limits";
import { canCreateMailboxInOrg } from "@/lib/cloud/plans";
import { isCloudEdition } from "@/lib/edition";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import {
  ensureInviteTables,
  generateInviteToken,
  listPendingInvites,
  sendInviteEmail,
} from "@/lib/admin/invites";
import { companyEmailLogoUrl } from "@/lib/branding";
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
  const orgId = actor.org_id || "org-default";
  const invites = listPendingInvites(db, orgId);
  return NextResponse.json({ invites });
}

const createInviteSchema = z.object({
  name: z.string().trim().min(1).max(80),
  username: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Only letters, numbers, ., _, - allowed"),
  domainId: z.string().min(1),
  personalEmail: z.string().trim().email("Enter a valid personal email address").max(254),
  role: z.enum(["owner", "admin", "member"]).default("member"),
  quotaMb: z.number().min(50).max(1_000_000).optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid invite input" },
      { status: 400 }
    );
  }

  if (!canGrantRole(actor.role, parsed.data.role)) {
    return NextResponse.json(
      { error: tErr("onlyAnOwnerCanInviteOwners") },
      { status: 403 }
    );
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  ensureInviteTables(db);

  if (isCloudEdition()) {
    const check = canCreateMailboxInOrg(db, orgId, 1);
    if (!check.allowed) {
      return NextResponse.json({ error: check.reason }, { status: 403 });
    }
  }

  const domain = db
    .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
    .get(parsed.data.domainId, orgId) as { id: string; name: string } | undefined;

  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }

  const email = `${parsed.data.username.toLowerCase()}@${domain.name}`;
  const existingUser = db
    .prepare("SELECT id FROM users WHERE lower(email) = ?")
    .get(email);
  if (existingUser) {
    return NextResponse.json(
      { error: tErr("aMailboxWithThatAddressAlready") },
      { status: 409 }
    );
  }

  const existingInvite = db
    .prepare(
      `SELECT id FROM org_invites
       WHERE lower(email) = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`
    )
    .get(email, new Date().toISOString());
  if (existingInvite) {
    return NextResponse.json(
      { error: tErr("anActiveInviteForThatAddress") },
      { status: 409 }
    );
  }

  const org = db
    .prepare("SELECT name, default_quota_bytes FROM organisations WHERE id = ?")
    .get(orgId) as { name?: string; default_quota_bytes?: number } | undefined;

  const quotaBytes = parsed.data.quotaMb
    ? Math.round(parsed.data.quotaMb * 1024 * 1024)
    : (org?.default_quota_bytes ?? 5368709120);
  const tooBig = mailboxLimitError(db, orgId, quotaBytes);
  if (tooBig) return NextResponse.json({ error: tooBig }, { status: 400 });

  const inviteId = crypto.randomUUID();
  const { rawToken, tokenHash } = generateInviteToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO org_invites (
       id, org_id, domain_id, email, name, role, personal_email,
       quota_bytes, token_hash, invited_by, expires_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    inviteId,
    orgId,
    domain.id,
    email,
    parsed.data.name,
    parsed.data.role,
    parsed.data.personalEmail.toLowerCase(),
    quotaBytes,
    tokenHash,
    actor.id,
    expiresAt
  );

  const origin =
    process.env.ZINQ_WEBMAIL_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    req.nextUrl.origin;
  const inviteUrl = `${origin.replace(/\/+$/, "")}/invite/${rawToken}`;

  const mailRes = await sendInviteEmail({
    personalEmail: parsed.data.personalEmail.toLowerCase(),
    recipientName: parsed.data.name,
    mailboxEmail: email,
    orgName: org?.name || "your organisation",
    inviterName: actor.name || actor.email,
    inviteUrl,
    brand: { name: org?.name || "", logoUrl: companyEmailLogoUrl(db, orgId, origin) },
  });

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "user.invited",
    target: email,
    metadata: {
      role: parsed.data.role,
      personalEmail: parsed.data.personalEmail.toLowerCase(),
      emailSent: mailRes.sent,
    },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    invite: {
      id: inviteId,
      email,
      name: parsed.data.name,
      role: parsed.data.role,
      personal_email: parsed.data.personalEmail.toLowerCase(),
      expires_at: expiresAt,
    },
    emailSent: mailRes.sent,
  });
}
