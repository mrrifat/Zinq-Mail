import { orgPasswordError } from "@/lib/security/password-policy";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import { getSessionUser, hashPassword, isAdminRole } from "@/lib/auth";
import { canGrantRole, checkUserChange } from "@/lib/roles";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { mailboxLimitError } from "@/lib/cloud/storage-limits";
import { canCreateMailboxInOrg } from "@/lib/cloud/plans";
import { isCloudEdition } from "@/lib/edition";
import { seedWelcomeMessages } from "@/lib/seed-demo";
import { getErrorT } from "@/lib/i18n-errors";

const bulkSchema = z.object({
  domainId: z.string().min(1),
  csv: z.string().min(1).max(200_000),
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
  const parsed = bulkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidCsvPayload") }, { status: 400 });
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const domain = db
    .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
    .get(parsed.data.domainId, orgId) as
    | { id: string; name: string }
    | undefined;

  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }

  const org = db
    .prepare("SELECT default_quota_bytes FROM organisations WHERE id = ?")
    .get(orgId) as { default_quota_bytes: number } | undefined;
  const quotaBytes = org?.default_quota_bytes ?? 5368709120;

  const lines = parsed.data.csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const created: string[] = [];
  const skipped: Array<{ line: string; reason: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && line.toLowerCase().startsWith("name,")) continue; // skip CSV header

    const [rawName, rawUser, rawPass, rawRole] = line
      .split(",")
      .map((s) => (s || "").trim());

    if (!rawName || !rawUser || !rawPass || rawPass.length < 6) {
      skipped.push({ line, reason: "Requires name,username,password(>=6)" });
      continue;
    }

    if (isCloudEdition()) {
      const check = canCreateMailboxInOrg(db, orgId, 1);
      if (!check.allowed) {
        skipped.push({ line, reason: check.reason || "Plan limit reached" });
        continue;
      }
    }

    if (!/^[a-zA-Z0-9._-]+$/.test(rawUser)) {
      skipped.push({ line, reason: "Invalid username characters" });
      continue;
    }

    const email = `${rawUser.toLowerCase()}@${domain.name}`;
    const exists = db
      .prepare("SELECT id FROM users WHERE lower(email) = ?")
      .get(email);
    if (exists) {
      skipped.push({ line, reason: "Already exists" });
      continue;
    }

    const role =
      rawRole === "admin" || rawRole === "owner" ? rawRole : "member";
    if (!canGrantRole(actor.role, role)) {
      skipped.push({ line, reason: "Only an owner can create owners and admins" });
      continue;
    }
    const policyError = orgPasswordError(db, orgId, rawPass);
    if (policyError) {
      skipped.push({ line, reason: policyError });
      continue;
    }
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(rawPass);

    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, storage_quota_bytes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      email,
      rawName,
      passwordHash,
      orgId,
      domain.id,
      role,
      quotaBytes
    );

    createDefaultLabelsForUser(db, userId, { orgId });
    seedWelcomeMessages(db, userId, email, rawName, domain.name, role);
    created.push(email);
  }

  return NextResponse.json({ created, skipped });
}

const bulkPatchSchema = z.object({
  userIds: z.array(z.string().min(1)).min(1).max(200),
  action: z.enum(["suspend", "activate", "set_quota", "revoke_sessions"]),
  quotaMb: z.number().min(50).max(1_000_000).optional(),
});

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = bulkPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid bulk payload" },
      { status: 400 }
    );
  }

  if (parsed.data.action === "set_quota" && parsed.data.quotaMb === undefined) {
    return NextResponse.json(
      { error: tErr("quotambIsRequiredForSetQuota") },
      { status: 400 }
    );
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  if (parsed.data.action === "set_quota") {
    const tooBig = mailboxLimitError(db, orgId, Math.round((parsed.data.quotaMb as number) * 1024 * 1024));
    if (tooBig) return NextResponse.json({ error: tooBig }, { status: 400 });
  }
  const updated: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];

  for (const id of parsed.data.userIds) {
    const target = db
      .prepare("SELECT id, org_id, role, status FROM users WHERE id = ?")
      .get(id) as
      | { id: string; org_id: string; role: string; status: string }
      | undefined;

    if (!target || target.org_id !== orgId) {
      skipped.push({ id, reason: "User not found" });
      continue;
    }

    if (parsed.data.action === "suspend" && id === actor.id) {
      skipped.push({ id, reason: "Cannot suspend yourself" });
      continue;
    }

    const denied = checkUserChange(
      db,
      { ...actor, org_id: orgId },
      target,
      { suspend: parsed.data.action === "suspend" }
    );
    if (denied) {
      skipped.push({ id, reason: denied });
      continue;
    }

    if (parsed.data.action === "suspend") {
      db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(id);
      db.prepare(
        "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL"
      ).run(id);
    } else if (parsed.data.action === "activate") {
      db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(id);
    } else if (parsed.data.action === "set_quota") {
      db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE id = ?").run(
        Math.round((parsed.data.quotaMb as number) * 1024 * 1024),
        id
      );
    } else if (parsed.data.action === "revoke_sessions") {
      db.prepare(
        "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL"
      ).run(id);
    }

    updated.push(id);
  }

  if (updated.length > 0) {
    recordAdminAudit(db, {
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: `user.bulk_${parsed.data.action}`,
      target: `${updated.length} mailbox(es)`,
      metadata: { updated, quotaMb: parsed.data.quotaMb },
      ip: getClientIp(req.headers),
    });
  }

  return NextResponse.json({ updated, skipped });
}
