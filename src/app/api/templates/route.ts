import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const templates = db
    .prepare(
      "SELECT * FROM email_templates WHERE user_id = ? ORDER BY name ASC, created_at DESC"
    )
    .all(user.id);

  return NextResponse.json({ templates });
}

const createSchema = z.object({
  name: z.string().min(1).max(120),
  subject: z.string().max(300).default(""),
  body: z.string().max(20000).default(""),
  category: z.string().max(60).default("general"),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const raw = await req.json();
  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid template" },
      { status: 400 }
    );
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO email_templates (id, user_id, name, subject, body, category, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    user.id,
    parsed.data.name.trim(),
    parsed.data.subject.trim(),
    parsed.data.body,
    parsed.data.category.trim() || "general",
    now,
    now
  );

  const template = db
    .prepare("SELECT * FROM email_templates WHERE id = ?")
    .get(id);

  return NextResponse.json({ template }, { status: 201 });
}
