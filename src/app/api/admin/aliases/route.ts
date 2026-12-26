import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import {
  getSharedInboxMemberRoles,
  getSharedInboxSettings,
  getSharedInboxStatsByOrg,
} from "@/lib/mail/shared-inbox-settings";
import { getGroupPostPermission } from "@/lib/mail/org-mail-policy";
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

  const orgId = actor.org_id || "org-default";
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, domain_id, address, type, targets, created_at FROM aliases WHERE org_id = ? ORDER BY created_at DESC"
    )
    .all(orgId) as Array<{
    id: string;
    domain_id: string;
    address: string;
    type: string;
    targets: string;
    created_at: string;
  }>;

  const statsByAlias = getSharedInboxStatsByOrg(db, orgId);

  return NextResponse.json({
    aliases: rows.map((r) => ({
      ...r,
      targets: JSON.parse(r.targets || "[]"),
      ...(r.type === "shared"
        ? {
            settings: getSharedInboxSettings(db, r.id),
            memberRoles: getSharedInboxMemberRoles(db, r.id),
            stats: statsByAlias[r.id] || {
              memberCount: 0,
              openCount: 0,
              unassignedCount: 0,
            },
          }
        : {}),
      ...(r.type === "group"
        ? {
            groupSettings: {
              postPermission: getGroupPostPermission(db, r.id),
            },
          }
        : {}),
    })),
  });
}

const createAliasSchema = z.object({
  localPart: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  domainId: z.string().min(1),
  type: z.enum(["alias", "group", "shared"]),
  targets: z.array(z.string().email()).min(1),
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
  const parsed = createAliasSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid alias payload" },
      { status: 400 }
    );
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

  const address = `${parsed.data.localPart.toLowerCase()}@${domain.name}`;
  const conflictUser = db
    .prepare("SELECT id FROM users WHERE lower(email) = ?")
    .get(address);
  const conflictAlias = db
    .prepare("SELECT id FROM aliases WHERE lower(address) = ?")
    .get(address);

  if (conflictUser || conflictAlias) {
    return NextResponse.json(
      { error: tErr("addressAlreadyInUse", { address }) },
      { status: 409 }
    );
  }

  const id = crypto.randomUUID();
  const targets = Array.from(
    new Set(parsed.data.targets.map((t) => t.trim().toLowerCase()))
  );

  db.prepare(
    `INSERT INTO aliases (id, org_id, domain_id, address, type, targets)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, orgId, domain.id, address, parsed.data.type, JSON.stringify(targets));

  if (parsed.data.type === "shared") {
    const memberStmt = db.prepare(
      "INSERT OR IGNORE INTO shared_inbox_members (alias_id, user_id) VALUES (?, ?)"
    );
    for (const email of targets) {
      const member = db
        .prepare("SELECT id FROM users WHERE lower(email) = ? AND org_id = ?")
        .get(email, orgId) as { id: string } | undefined;
      if (member) {
        memberStmt.run(id, member.id);
      }
    }
  }

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "address.created",
    target: address,
    metadata: { type: parsed.data.type, targets },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    alias: { id, address, type: parsed.data.type, targets },
  });
}
