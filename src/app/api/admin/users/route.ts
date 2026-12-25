import { orgPasswordError } from "@/lib/security/password-policy";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import { getSessionUser, hashPassword, isAdminRole } from "@/lib/auth";
import { canGrantRole } from "@/lib/roles";
import { mailboxLimitError } from "@/lib/cloud/storage-limits";
import { canCreateMailboxInOrg } from "@/lib/cloud/plans";
import { ensureBrandingTables, userAvatarUrl } from "@/lib/branding";
import { isCloudEdition } from "@/lib/edition";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { seedWelcomeMessages } from "@/lib/seed-demo";
import {
  ensureInviteTables,
  listPendingInvites,
  setMustChangePassword,
} from "@/lib/admin/invites";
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
  ensureInviteTables(db);
  ensureBrandingTables(db);
  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.status, u.domain_id,
              u.storage_quota_bytes, u.storage_used_bytes, u.forward_to,
              u.totp_enabled, u.created_at, u.avatar_color,
              ua.updated_at as photo_at,
              COALESCE(f.must_change_password, 0) as must_change_password,
              (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) as last_seen_at
       FROM users u
       LEFT JOIN user_security_flags f ON f.user_id = u.id
       LEFT JOIN user_avatars ua ON ua.user_id = u.id AND ua.avatar_data_url != ''
       WHERE u.org_id = ?
       ORDER BY u.created_at ASC`
    )
    .all(orgId) as Array<{ id: string; photo_at: string | null } & Record<string, unknown>>;
  const users = rows.map(({ photo_at, ...u }) => ({ ...u, avatar_url: photo_at ? userAvatarUrl(u.id, photo_at) : "" }));

  const invites = listPendingInvites(db, orgId);

  return NextResponse.json({ users, invites });
}

const createUserSchema = z.object({
  name: z.string().min(1).max(80),
  username: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  domainId: z.string().min(1),
  password: z.string().min(6).max(128),
  role: z.enum(["owner", "admin", "member"]).default("member"),
  quotaMb: z.number().min(50).max(1_000_000).optional(),
  temporaryPassword: z.boolean().default(false),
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

  const body = await req.json();
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  if (!canGrantRole(actor.role, parsed.data.role)) {
    return NextResponse.json(
      { error: tErr("onlyAnOwnerCanCreateOwners") },
      { status: 403 }
    );
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";

  if (isCloudEdition()) {
    const check = canCreateMailboxInOrg(db, orgId, 1);
    if (!check.allowed) {
      return NextResponse.json({ error: check.reason }, { status: 403 });
    }
  }
  const domain = db
    .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
    .get(parsed.data.domainId, orgId) as
    | { id: string; name: string }
    | undefined;

  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }

  const email = `${parsed.data.username.toLowerCase()}@${domain.name}`;
  const existing = db
    .prepare("SELECT id FROM users WHERE lower(email) = ?")
    .get(email);
  if (existing) {
    return NextResponse.json(
      { error: tErr("mailboxAlreadyExists") },
      { status: 409 }
    );
  }

  const org = db
    .prepare("SELECT default_quota_bytes FROM organisations WHERE id = ?")
    .get(orgId) as { default_quota_bytes: number } | undefined;

  const quotaBytes = parsed.data.quotaMb
    ? Math.round(parsed.data.quotaMb * 1024 * 1024)
    : (org?.default_quota_bytes ?? 5368709120);
  const tooBig = mailboxLimitError(db, orgId, quotaBytes);
  if (tooBig) return NextResponse.json({ error: tooBig }, { status: 400 });

  const policyError = orgPasswordError(db, orgId, parsed.data.password);
  if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(parsed.data.password);

  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, storage_quota_bytes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    email,
    parsed.data.name.trim(),
    passwordHash,
    orgId,
    domain.id,
    parsed.data.role,
    quotaBytes
  );

  createDefaultLabelsForUser(db, userId, { orgId });
  seedWelcomeMessages(db, userId, email, parsed.data.name.trim(), domain.name, parsed.data.role);
  if (parsed.data.temporaryPassword) {
    setMustChangePassword(db, userId, true);
  }

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "user.created",
    target: email,
    metadata: { role: parsed.data.role },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    user: {
      id: userId,
      email,
      name: parsed.data.name.trim(),
      role: parsed.data.role,
      status: "active",
      storage_quota_bytes: quotaBytes,
      storage_used_bytes: 0,
    },
  });
}
