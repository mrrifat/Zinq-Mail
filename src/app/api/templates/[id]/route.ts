import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

const updateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  subject: z.string().max(300).optional(),
  body: z.string().max(20000).optional(),
  category: z.string().max(60).optional(),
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

  const { id } = await context.params;
  const raw = await req.json();
  const parsed = updateSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidTemplateUpdate") }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM email_templates WHERE id = ? AND user_id = ?")
    .get(id, user.id) as Record<string, unknown> | undefined;

  if (!existing) {
    return NextResponse.json({ error: tErr("templateNotFound") }, { status: 404 });
  }

  db.prepare(
    `UPDATE email_templates
     SET name = ?, subject = ?, body = ?, category = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.name !== undefined
      ? parsed.data.name.trim()
      : (existing.name as string),
    parsed.data.subject !== undefined
      ? parsed.data.subject.trim()
      : (existing.subject as string),
    parsed.data.body !== undefined
      ? parsed.data.body
      : (existing.body as string),
    parsed.data.category !== undefined
      ? parsed.data.category.trim()
      : (existing.category as string),
    new Date().toISOString(),
    id,
    user.id
  );

  const updated = db
    .prepare("SELECT * FROM email_templates WHERE id = ?")
    .get(id);
  return NextResponse.json({ template: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();
  const res = db
    .prepare("DELETE FROM email_templates WHERE id = ? AND user_id = ?")
    .run(id, user.id);

  if (res.changes === 0) {
    return NextResponse.json({ error: tErr("templateNotFound") }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
