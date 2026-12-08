import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, verifyPassword } from "@/lib/auth";
import {
  generateRecoveryPhrase,
  hasUserRecoveryPhrase,
  setUserRecoveryPhrase,
} from "@/lib/security/account-recovery";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ configured: hasUserRecoveryPhrase(user.id) });
}

const postSchema = z.object({
  currentPassword: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Current password required" }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT password_hash FROM users WHERE id = ?")
    .get(user.id) as { password_hash: string } | undefined;

  if (!row || !(await verifyPassword(parsed.data.currentPassword, row.password_hash))) {
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 403 });
  }

  const phrase = generateRecoveryPhrase();
  setUserRecoveryPhrase(user.id, phrase);
  return NextResponse.json({ phrase });
}
