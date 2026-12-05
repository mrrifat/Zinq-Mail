import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT a.id, a.filename, a.content_type, a.size, a.created_at, m.from_email, m.subject
       FROM attachments a
       JOIN messages m ON m.id = a.message_id
       WHERE m.user_id = ? AND m.folder != 'trash'
       ORDER BY a.created_at DESC
       LIMIT 6`
    )
    .all(user.id);

  return NextResponse.json({ attachments: rows });
}
