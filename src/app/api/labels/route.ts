import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const labels = db
    .prepare(
      "SELECT id, name, color FROM labels WHERE user_id = ? ORDER BY name ASC"
    )
    .all(user.id);

  return NextResponse.json({ labels });
}

const labelSchema = z.object({
  name: z.string().min(1).max(32),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6366f1"),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = labelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid label name and hex color required" },
      { status: 400 }
    );
  }

  const db = getDb();
  const id = crypto.randomUUID();
  try {
    db.prepare(
      "INSERT INTO labels (id, user_id, name, color) VALUES (?, ?, ?, ?)"
    ).run(id, user.id, parsed.data.name.trim(), parsed.data.color);
    return NextResponse.json({
      label: { id, name: parsed.data.name.trim(), color: parsed.data.color },
    });
  } catch {
    return NextResponse.json(
      { error: "Label already exists" },
      { status: 409 }
    );
  }
}
