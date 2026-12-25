import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

const updateSchema = z.object({
  email: z.string().email().optional(),
  name: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
  notes: z.string().max(2000).optional(),
  is_favorite: z.boolean().optional(),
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
  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidContactUpdate") }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM contacts WHERE id = ? AND user_id = ?")
    .get(id, user.id) as Record<string, unknown> | undefined;

  if (!existing) {
    return NextResponse.json({ error: tErr("contactNotFound") }, { status: 404 });
  }

  const nextEmail = parsed.data.email
    ? parsed.data.email.trim().toLowerCase()
    : (existing.email as string);
  const nextName =
    parsed.data.name !== undefined
      ? parsed.data.name.trim()
      : (existing.name as string);
  const nextCompany =
    parsed.data.company !== undefined
      ? parsed.data.company.trim()
      : (existing.company as string);
  const nextPhone =
    parsed.data.phone !== undefined
      ? parsed.data.phone.trim()
      : (existing.phone as string);
  const nextNotes =
    parsed.data.notes !== undefined
      ? parsed.data.notes.trim()
      : (existing.notes as string);
  const nextFav =
    parsed.data.is_favorite !== undefined
      ? parsed.data.is_favorite
        ? 1
        : 0
      : (existing.is_favorite as number);

  db.prepare(
    `UPDATE contacts
     SET email = ?, name = ?, company = ?, phone = ?, notes = ?, is_favorite = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    nextEmail,
    nextName,
    nextCompany,
    nextPhone,
    nextNotes,
    nextFav,
    new Date().toISOString(),
    id,
    user.id
  );

  const updated = db.prepare("SELECT * FROM contacts WHERE id = ?").get(id);
  return NextResponse.json({ contact: updated });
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
    .prepare("DELETE FROM contacts WHERE id = ? AND user_id = ?")
    .run(id, user.id);

  if (res.changes === 0) {
    return NextResponse.json({ error: tErr("contactNotFound") }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
