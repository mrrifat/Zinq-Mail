import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import { ensureFollowUpNudgesTable, scheduleFollowUpNudge } from "@/lib/mail/followups";
import { getErrorT } from "@/lib/i18n-errors";

const bodySchema = z.object({ days: z.number().int().min(1).max(30) });

// "Remind me if no reply" on a message already sent. Same nudge as the
// compose option: it surfaces as a reminder unless someone replies first.
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const db = getDb();
  const gate = canUseCloudFeature(db, user, "follow_up_nudges");
  if (!gate.allowed) {
    return NextResponse.json({ error: gate.reason || "Not available on your plan" }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("pick1To30Days") }, { status: 400 });
  }

  const { id } = await context.params;
  const msg = db
    .prepare(
      `SELECT id, thread_id, subject, to_emails FROM messages
       WHERE id = ? AND user_id = ? AND folder = 'sent' AND COALESCE(shared_alias_id, '') = ''`
    )
    .get(id, user.id) as { id: string; thread_id: string; subject: string; to_emails: string } | undefined;
  if (!msg) {
    return NextResponse.json({ error: tErr("onlyMessagesYouSentCanHave") }, { status: 404 });
  }

  let recipients: string[] = [];
  try {
    const parsedTo = JSON.parse(msg.to_emails || "[]");
    if (Array.isArray(parsedTo)) recipients = parsedTo.map(String);
  } catch {
    recipients = [];
  }

  // One waiting reminder per message: replace an earlier one.
  ensureFollowUpNudgesTable(db);
  db.prepare(
    "UPDATE follow_up_nudges SET status = 'dismissed' WHERE user_id = ? AND message_id = ? AND status = 'pending'"
  ).run(user.id, msg.id);
  const nudge = scheduleFollowUpNudge(db, {
    userId: user.id,
    messageId: msg.id,
    threadId: msg.thread_id || msg.id,
    subject: msg.subject,
    recipients,
    days: parsed.data.days,
  });
  return NextResponse.json({ ok: true, remindAt: nudge.remind_at });
}
