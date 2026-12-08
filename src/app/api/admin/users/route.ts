import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import { getSessionUser, hashPassword, isAdminRole } from "@/lib/auth";
import { canGrantRole } from "@/lib/roles";
import { canCreateMailboxInOrg } from "@/lib/cloud/plans";
import { isCloudEdition } from "@/lib/edition";
import { recordEeAuditIfActive } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { seedWelcomeMessages } from "@/lib/seed-demo";

export async function GET() {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const users = db
    .prepare(
      `SELECT id, email, name, role, status, domain_id,
              storage_quota_bytes, storage_used_bytes, forward_to,
              totp_enabled, created_at
       FROM users
       WHERE org_id = ?
       ORDER BY created_at ASC`
    )
    .all(actor.org_id || "org-default");

  return NextResponse.json({ users });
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
});

export async function POST(req: NextRequest) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
      { error: "Only an owner can create owners and admins" },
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
    return NextResponse.json({ error: "Domain not found" }, { status: 404 });
  }

  const email = `${parsed.data.username.toLowerCase()}@${domain.name}`;
  const existing = db
    .prepare("SELECT id FROM users WHERE lower(email) = ?")
    .get(email);
  if (existing) {
    return NextResponse.json(
      { error: "Mailbox already exists" },
      { status: 409 }
    );
  }

  const org = db
    .prepare("SELECT default_quota_bytes FROM organisations WHERE id = ?")
    .get(orgId) as { default_quota_bytes: number } | undefined;

  const quotaBytes = parsed.data.quotaMb
    ? Math.round(parsed.data.quotaMb * 1024 * 1024)
    : (org?.default_quota_bytes ?? 5368709120);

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
  seedWelcomeMessages(db, userId, email, parsed.data.name.trim(), domain.name);

  recordEeAuditIfActive(orgId, {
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
