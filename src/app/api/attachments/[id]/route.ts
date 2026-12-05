import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();

  const att = db
    .prepare(
      `SELECT a.filename, a.content_type, a.content_base64
       FROM attachments a
       JOIN messages m ON m.id = a.message_id
       WHERE a.id = ? AND m.user_id = ?`
    )
    .get(id, user.id) as
    | { filename: string; content_type: string; content_base64: string }
    | undefined;

  if (!att) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
  }

  const buffer = Buffer.from(att.content_base64, "base64");
  return new NextResponse(buffer, {
    headers: {
      "Content-Type": att.content_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(att.filename)}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
