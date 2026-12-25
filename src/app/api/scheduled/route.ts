import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { processDueScheduledMessages } from "@/lib/mail/scheduler";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  await processDueScheduledMessages();
  const db = getDb();

  const items = db
    .prepare(
      `SELECT id, from_email, from_name, to_emails, cc_emails, subject, text_body, send_at, kind, status, created_at
       FROM scheduled_messages
       WHERE user_id = ? AND status = 'pending'
       ORDER BY send_at ASC`
    )
    .all(user.id) as Array<Record<string, unknown>>;

  return NextResponse.json({
    scheduled: items.map((item) => ({
      ...item,
      to_emails: JSON.parse((item.to_emails as string) || "[]"),
      cc_emails: JSON.parse((item.cc_emails as string) || "[]"),
    })),
  });
}
