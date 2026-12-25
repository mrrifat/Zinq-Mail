import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

const ENTRY_REGEX = /^([a-z0-9._%+-]+@)?[a-z0-9.-]+\.[a-z]{2,}$/i;

const addEntrySchema = z.object({
  listType: z.enum(["blocked", "safe"]),
  entry: z
    .string()
    .trim()
    .min(3)
    .max(254)
    .regex(ENTRY_REGEX, "Enter a valid email address or domain (e.g. user@example.com or example.com)"),
});

interface SenderListRow {
  id: string;
  list_type: "blocked" | "safe";
  entry: string;
  created_at: string;
}

function getLists(userId: string) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, list_type, entry, created_at
       FROM sender_lists
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(userId) as SenderListRow[];

  return {
    blocked: rows.filter((r) => r.list_type === "blocked"),
    safe: rows.filter((r) => r.list_type === "safe"),
  };
}

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  return NextResponse.json(getLists(user.id));
}

export async function POST(req: NextRequest) {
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

  const parsed = addEntrySchema.safeParse(body);
  if (!parsed.success) {
    const msg =
      parsed.error.flatten().fieldErrors.entry?.[0] || "Invalid email or domain";
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const normalized = parsed.data.entry.toLowerCase();
  const db = getDb();
  // An address is on one list at a time: the safe list wins over blocked, so
  // blocking someone marked safe would otherwise do nothing.
  db.prepare(
    "DELETE FROM sender_lists WHERE user_id = ? AND entry = ? AND list_type != ?"
  ).run(user.id, normalized, parsed.data.listType);
  db.prepare(
    `INSERT OR IGNORE INTO sender_lists (id, user_id, list_type, entry)
     VALUES (?, ?, ?, ?)`
  ).run(crypto.randomUUID(), user.id, parsed.data.listType, normalized);

  return NextResponse.json(getLists(user.id), { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: tErr("missingEntryId") }, { status: 400 });
  }

  const db = getDb();
  db.prepare("DELETE FROM sender_lists WHERE id = ? AND user_id = ?").run(
    id,
    user.id
  );
  return NextResponse.json(getLists(user.id));
}
