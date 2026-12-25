import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { performMessageUnsubscribe } from "@/lib/mail/unsubscribe";
import { getErrorT } from "@/lib/i18n-errors";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();

  const msg = db
    .prepare(
      `SELECT id, from_email, html_body, text_body
       FROM messages
       WHERE id = ? AND user_id = ?`
    )
    .get(id, user.id) as
    | {
        id: string;
        from_email: string;
        html_body: string;
        text_body: string;
      }
    | undefined;

  if (!msg) {
    return NextResponse.json({ error: tErr("messageNotFound") }, { status: 404 });
  }

  const result = await performMessageUnsubscribe(db, {
    userId: user.id,
    messageId: msg.id,
    fromEmail: msg.from_email,
    htmlBody: msg.html_body,
    textBody: msg.text_body,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error || "Unsubscribe failed" },
      { status: 400 }
    );
  }

  return NextResponse.json(result);
}
