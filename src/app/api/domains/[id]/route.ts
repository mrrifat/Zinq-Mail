import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";

const patchDomainSchema = z.object({
  catchAllUserId: z.string().nullable(),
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
  const parsed = patchDomainSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const db = getDb();
  db.prepare(
    "UPDATE domains SET catch_all_user_id = ? WHERE id = ? AND org_id = ?"
  ).run(parsed.data.catchAllUserId, id, actor.org_id || "org-default");

  return NextResponse.json({ ok: true });
}
