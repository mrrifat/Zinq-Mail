import { auditAdminAction } from "@/lib/admin-audit";
import { orgPasswordError } from "@/lib/security/password-policy";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, hashPassword, isAdminRole } from "@/lib/auth";
import { canManageUser } from "@/lib/roles";
import { getErrorT } from "@/lib/i18n-errors";

const resetSchema = z.object({
  newPassword: z.string().min(8).max(128),
});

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
    return NextResponse.json(
      { error: tErr("onlyAdministratorsCanResetUserPasswords") },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await req.json();
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid password" },
      { status: 400 }
    );
  }

  const db = getDb();
  const target = db
    .prepare("SELECT id, email, role FROM users WHERE id = ? AND org_id = ?")
    .get(id, actor.org_id || "org-default") as { id: string; email: string; role: string } | undefined;
  if (!target) {
    return NextResponse.json({ error: tErr("userNotFound") }, { status: 404 });
  }
  if (target.id !== actor.id && !canManageUser(actor.role, target.role)) {
    return NextResponse.json(
      { error: tErr("onlyAnOwnerCanResetAn") },
      { status: 403 }
    );
  }

  const policyError = orgPasswordError(db, actor.org_id || "org-default", parsed.data.newPassword);
  if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });

  const hash = await hashPassword(parsed.data.newPassword);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, id);
  db.prepare(
    "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL"
  ).run(id);
  auditAdminAction(db, actor, req.headers, "user.password_reset", target.email);

  return NextResponse.json({ ok: true });
}
