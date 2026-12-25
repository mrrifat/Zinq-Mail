import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

// What the sender card shows: the saved contact (if any) and how much mail
// this person has had from that address. Own mailbox only.
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
  if (!email || email.length > 254 || !email.includes("@")) {
    return NextResponse.json({ error: tErr("invalidEmail") }, { status: 400 });
  }
  const db = getDb();
  const contact = db
    .prepare(
      "SELECT id, name, company, phone, is_favorite FROM contacts WHERE user_id = ? AND email = ?"
    )
    .get(user.id, email) as
    | { id: string; name: string; company: string; phone: string; is_favorite: number }
    | undefined;
  const stats = db
    .prepare(
      `SELECT COUNT(*) as c, MAX(created_at) as last_at FROM messages
       WHERE user_id = ? AND COALESCE(shared_alias_id, '') = '' AND LOWER(from_email) = ?
         AND folder NOT IN ('trash', 'spam')`
    )
    .get(user.id, email) as { c: number; last_at: string | null } | undefined;
  const blocked = db
    .prepare(
      "SELECT 1 FROM sender_lists WHERE user_id = ? AND list_type = 'blocked' AND (entry = ? OR entry = ?)"
    )
    .get(user.id, email, email.split("@")[1] || "");
  return NextResponse.json({
    contact: contact || null,
    messageCount: Number(stats?.c || 0),
    lastAt: stats?.last_at || null,
    blocked: Boolean(blocked),
  });
}
