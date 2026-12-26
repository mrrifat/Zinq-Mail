import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { deleteOrgLabel, updateOrgLabel } from "@/lib/labels/org-labels";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

const updateSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  sortOrder: z.number().int().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: tErr("invalidJson") }, { status: 400 });
  }

  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidLabelUpdate") }, { status: 400 });
  }

  const { id } = await context.params;
  const db = getDb();
  const result = updateOrgLabel(db, user, id, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, result.error) }, { status: result.status });
  }
  auditAdminAction(db, user, req.headers, "org_label.updated", result.label.name, parsed.data);
  return NextResponse.json({ orgLabel: result.label });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();
  const result = deleteOrgLabel(db, user, id);
  if (!result.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, result.error) }, { status: result.status });
  }
  auditAdminAction(db, user, req.headers, "org_label.deleted", result.name);
  return NextResponse.json({ ok: true });
}
