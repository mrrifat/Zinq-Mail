import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { authenticateApiKey } from "@/lib/api/keys";

export async function GET(req: NextRequest) {
  const principal = authenticateApiKey(req, "contacts:read");
  if (!principal) {
    return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
  }

  const db = getDb();
  const contacts = db
    .prepare("SELECT id, email, name, company, phone, notes FROM contacts WHERE user_id = ? ORDER BY name ASC")
    .all(principal.userId);

  return NextResponse.json({ contacts });
}

const createSchema = z.object({
  email: z.string().email(),
  name: z.string().max(120).default(""),
  company: z.string().max(120).default(""),
  phone: z.string().max(40).default(""),
});

export async function POST(req: NextRequest) {
  const principal = authenticateApiKey(req, "contacts:write");
  if (!principal) {
    return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid contact" }, { status: 400 });
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR REPLACE INTO contacts (id, user_id, email, name, company, phone, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    principal.userId,
    parsed.data.email.trim().toLowerCase(),
    parsed.data.name.trim(),
    parsed.data.company.trim(),
    parsed.data.phone.trim(),
    now,
    now
  );

  const contact = db.prepare("SELECT * FROM contacts WHERE id = ?").get(id);
  return NextResponse.json({ contact }, { status: 201 });
}
