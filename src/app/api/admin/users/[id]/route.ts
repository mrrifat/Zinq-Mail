import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { checkUserChange } from "@/lib/roles";

const patchUserSchema = z.object({
  role: z.enum(["owner", "admin", "member"]).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  quotaMb: z.number().min(50).max(1_000_000).optional(),
  forwardTo: z.string().max(254).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const db = getDb();
  const target = db
    .prepare("SELECT id, org_id, role, status FROM users WHERE id = ?")
    .get(id) as
    | { id: string; org_id: string; role: string; status: string }
    | undefined;

  if (!target || target.org_id !== (actor.org_id || "org-default")) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const denied = checkUserChange(
    db,
    { ...actor, org_id: actor.org_id || "org-default" },
    target,
    {
      role: parsed.data.role,
      suspend: parsed.data.status === "suspended",
    }
  );
  if (denied) {
    return NextResponse.json({ error: denied }, { status: 403 });
  }

  if (parsed.data.role) {
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(
      parsed.data.role,
      id
    );
  }
  if (parsed.data.status) {
    if (id === actor.id && parsed.data.status === "suspended") {
      return NextResponse.json(
        { error: "You cannot suspend yourself" },
        { status: 400 }
      );
    }
    db.prepare("UPDATE users SET status = ? WHERE id = ?").run(
      parsed.data.status,
      id
    );
    if (parsed.data.status === "suspended") {
      db.prepare(
        "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?"
      ).run(id);
    }
  }
  if (parsed.data.quotaMb !== undefined) {
    db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE id = ?").run(
      Math.round(parsed.data.quotaMb * 1024 * 1024),
      id
    );
  }
  if (parsed.data.forwardTo !== undefined) {
    db.prepare("UPDATE users SET forward_to = ? WHERE id = ?").run(
      parsed.data.forwardTo.trim(),
      id
    );
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  if (id === actor.id) {
    return NextResponse.json(
      { error: "You cannot delete your own account" },
      { status: 400 }
    );
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const target = db
    .prepare("SELECT id, org_id, role FROM users WHERE id = ? AND org_id = ?")
    .get(id, orgId) as { id: string; org_id: string; role: string } | undefined;
  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
  const denied = checkUserChange(db, { ...actor, org_id: orgId }, target, {
    remove: true,
  });
  if (denied) {
    return NextResponse.json({ error: denied }, { status: 403 });
  }
  db.prepare("DELETE FROM users WHERE id = ? AND org_id = ?").run(id, orgId);
  return NextResponse.json({ ok: true });
}
