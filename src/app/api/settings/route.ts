import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

const settingsSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  signature: z.string().max(1000).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings" }, { status: 400 });
  }

  const db = getDb();
  if (parsed.data.name !== undefined) {
    db.prepare("UPDATE users SET name = ? WHERE id = ?").run(
      parsed.data.name.trim(),
      user.id
    );
  }
  if (parsed.data.signature !== undefined) {
    db.prepare("UPDATE users SET signature = ? WHERE id = ?").run(
      parsed.data.signature,
      user.id
    );
  }
  if (parsed.data.avatarColor !== undefined) {
    db.prepare("UPDATE users SET avatar_color = ? WHERE id = ?").run(
      parsed.data.avatarColor,
      user.id
    );
  }

  const updated = db
    .prepare(
      "SELECT id, email, name, domain_id, role, signature, avatar_color FROM users WHERE id = ?"
    )
    .get(user.id);

  return NextResponse.json({ user: updated });
}
