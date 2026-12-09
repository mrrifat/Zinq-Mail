import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req);
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const db = getDb();
  const staff = db
    .prepare(
      "SELECT id, user_id, email, staff_role, added_by, created_at FROM platform_staff ORDER BY created_at DESC"
    )
    .all();

  return NextResponse.json({
    staff,
    me: {
      email: actor.user.email,
      staffRole: actor.staffRole,
      permissions: actor.permissions,
    },
  });
}

const createStaffSchema = z.object({
  email: z.string().email(),
  staffRole: z.enum(["trust_safety", "billing_ops", "ops_monitor", "support"]),
});

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(
    req,
    "staff:manage"
  );
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid staff payload" },
      { status: 400 }
    );
  }

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const userRow = db
    .prepare("SELECT id FROM users WHERE email = ?")
    .get(email) as { id: string } | undefined;

  const existing = db
    .prepare("SELECT id FROM platform_staff WHERE email = ?")
    .get(email) as { id: string } | undefined;

  if (existing) {
    db.prepare(
      "UPDATE platform_staff SET staff_role = ?, user_id = ? WHERE id = ?"
    ).run(parsed.data.staffRole, userRow?.id || "", existing.id);
    const updated = db
      .prepare("SELECT * FROM platform_staff WHERE id = ?")
      .get(existing.id);
    recordPlatformAudit(req, actor, "staff.role_changed", email, { staffRole: parsed.data.staffRole });
    return NextResponse.json({ member: updated });
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO platform_staff (id, user_id, email, staff_role, added_by)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    id,
    userRow?.id || "",
    email,
    parsed.data.staffRole,
    actor.user.email
  );

  const member = db
    .prepare("SELECT * FROM platform_staff WHERE id = ?")
    .get(id);
  recordPlatformAudit(req, actor, "staff.added", email, { staffRole: parsed.data.staffRole });
  return NextResponse.json({ member }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(
    req,
    "staff:manage"
  );
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  const db = getDb();
  const removed = db.prepare("SELECT email, staff_role FROM platform_staff WHERE id = ?").get(id) as { email: string; staff_role: string } | undefined;
  db.prepare("DELETE FROM platform_staff WHERE id = ?").run(id);
  if (removed) recordPlatformAudit(req, actor, "staff.removed", removed.email, { staffRole: removed.staff_role });
  return NextResponse.json({ ok: true });
}
