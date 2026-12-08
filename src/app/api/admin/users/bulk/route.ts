import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import { getSessionUser, hashPassword, isAdminRole } from "@/lib/auth";
import { canGrantRole } from "@/lib/roles";
import { canCreateMailboxInOrg } from "@/lib/cloud/plans";
import { isCloudEdition } from "@/lib/edition";

const bulkSchema = z.object({
  domainId: z.string().min(1),
  csv: z.string().min(1).max(200_000),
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
  const parsed = bulkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid CSV payload" }, { status: 400 });
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const domain = db
    .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
    .get(parsed.data.domainId, orgId) as
    | { id: string; name: string }
    | undefined;

  if (!domain) {
    return NextResponse.json({ error: "Domain not found" }, { status: 404 });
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
    created.push(email);
  }

  return NextResponse.json({ created, skipped });
}
