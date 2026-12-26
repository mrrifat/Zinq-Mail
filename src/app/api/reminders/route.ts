import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { findWritableMessage } from "@/lib/mail/message-access";
import { getSessionUser } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import {
  listUserFollowUpNudges,
  processDueFollowUpNudges,
} from "@/lib/mail/followups";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const followUpGate = canUseCloudFeature(db, user, "follow_up_nudges");
  if (followUpGate.allowed) {
    processDueFollowUpNudges(db);
  }
  const nowIso = new Date().toISOString();

  const reminders = db
    .prepare(
      `SELECT id, thread_id, folder, from_email, from_name, subject, snippet, remind_at, reminder_note, reminder_triggered, created_at
       FROM messages
       WHERE user_id = ? AND remind_at != '' AND reminder_triggered = 0 AND folder NOT IN ('trash', 'spam')
       ORDER BY remind_at ASC`
    )
    .all(user.id) as Array<Record<string, unknown>>;

  const due = reminders.filter((r) => String(r.remind_at) <= nowIso);

  return NextResponse.json({
    reminders,
    dueCount: due.length,
    followUps: followUpGate.allowed ? listUserFollowUpNudges(db, user.id) : [],
    followUpAllowed: followUpGate.allowed,
  });
}

const dismissSchema = z.object({
  messageId: z.string().min(1),
  action: z.enum(["dismiss", "snooze"]),
  remindAt: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json();
  const parsed = dismissSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidReminderAction") }, { status: 400 });
  }

  const db = getDb();
  const access = findWritableMessage(db, parsed.data.messageId, user.id);
  if (!access.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, access.error) }, { status: access.status });
  }
  if (parsed.data.action === "dismiss") {
    db.prepare(
      "UPDATE messages SET reminder_triggered = 1, remind_at = '', reminder_note = '' WHERE id = ?"
    ).run(parsed.data.messageId);
    db.prepare(
      "UPDATE follow_up_nudges SET status = 'dismissed' WHERE message_id = ? AND user_id = ? AND status IN ('pending', 'due')"
    ).run(parsed.data.messageId, user.id);
    return NextResponse.json({ ok: true });
  }

  if (!parsed.data.remindAt) {
    return NextResponse.json({ error: tErr("remindatRequired") }, { status: 400 });
  }
  const dt = new Date(parsed.data.remindAt);
  if (Number.isNaN(dt.getTime())) {
    return NextResponse.json({ error: tErr("invalidDate") }, { status: 400 });
  }

  db.prepare(
    "UPDATE messages SET remind_at = ?, reminder_triggered = 0 WHERE id = ?"
  ).run(dt.toISOString(), parsed.data.messageId);

  return NextResponse.json({ ok: true, remindAt: dt.toISOString() });
}
