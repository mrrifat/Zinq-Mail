import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  createAppPassword,
  listAppPasswords,
  revokeAppPassword,
} from "@/lib/mail/mail-auth";
import { logUserEvent } from "@/lib/security/events";

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = getDb();
  return NextResponse.json({
    appPasswords: listAppPasswords(db, user.id),
  });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    const db = getDb();
    const created = await createAppPassword(db, user.id, parsed.data.name);
    logUserEvent(db, user, "app_password.created", req.headers, parsed.data.name);
    return NextResponse.json({ appPassword: created }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  const db = getDb();
  revokeAppPassword(db, user.id, id);
  logUserEvent(db, user, "app_password.revoked", req.headers);
  return NextResponse.json({ ok: true });
}
