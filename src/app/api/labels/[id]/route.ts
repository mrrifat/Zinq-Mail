import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureLabelSystemTables } from "@/lib/labels/schema";
import { getErrorT } from "@/lib/i18n-errors";

const updateLabelSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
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

  const parsed = updateLabelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidLabelUpdate") }, { status: 400 });
  }

  const { id } = await context.params;
  const db = getDb();
  const existing = db
    .prepare("SELECT id, name, color FROM labels WHERE id = ? AND user_id = ?")
    .get(id, user.id) as { id: string; name: string; color: string } | undefined;

  if (!existing) {
    return NextResponse.json({ error: tErr("labelNotFound") }, { status: 404 });
  }

  const nextName = parsed.data.name ?? existing.name;
  const nextColor = parsed.data.color ?? existing.color;
  try {
    db.prepare(
      "UPDATE labels SET name = ?, color = ? WHERE id = ? AND user_id = ?"
    ).run(nextName, nextColor, id, user.id);
  } catch {
    return NextResponse.json(
      { error: tErr("labelNameAlreadyExists") },
      { status: 409 }
    );
  }

  return NextResponse.json({
    label: { id, name: nextName, color: nextColor },
  });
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
  ensureLabelSystemTables(db);

  const existing = db
    .prepare("SELECT id, name, color FROM labels WHERE id = ? AND user_id = ?")
    .get(id, user.id) as { id: string; name: string; color: string } | undefined;

  if (!existing) {
    return NextResponse.json({ error: tErr("labelNotFound") }, { status: 404 });
  }

  const msgRows = db
    .prepare(
      `SELECT ml.message_id
       FROM message_labels ml
       JOIN messages m ON m.id = ml.message_id
       WHERE ml.label_id = ? AND m.user_id = ?`
    )
    .all(id, user.id) as Array<{ message_id: string }>;

  db.prepare("DELETE FROM message_label_meta WHERE label_id = ?").run(id);
  db.prepare("DELETE FROM labels WHERE id = ? AND user_id = ?").run(
    id,
    user.id
  );

  return NextResponse.json({
    ok: true,
    deleted: {
      id: existing.id,
      name: existing.name,
      color: existing.color,
      messageIds: msgRows.map((r) => r.message_id),
    },
  });
}
