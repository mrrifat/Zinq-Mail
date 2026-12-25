import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  cancelScheduledMessage,
  processDueScheduledMessages,
} from "@/lib/mail/scheduler";
import { getErrorT } from "@/lib/i18n-errors";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const result = cancelScheduledMessage(user.id, id);
  if (!result.cancelled) {
    return NextResponse.json(
      { error: tErr("scheduledMessageNotFoundOrAlready") },
      { status: 404 }
    );
  }

  // An undone password-protected email: its stored copy goes too.
  if (result.message?.protectedToken) {
    const { deleteProtectedByToken } = await import("@/lib/mail/protected-mail");
    const { getBlobStorage } = await import("@/lib/storage/blob");
    await deleteProtectedByToken(getDb(), getBlobStorage(), user.id, result.message.protectedToken);
  }
  const { protectedToken: _token, ...restored } = result.message || ({} as NonNullable<typeof result.message>);
  void _token;
  return NextResponse.json({
    ok: true,
    restored: result.message ? { ...restored, protected: Boolean(result.message.protectedToken) } : undefined,
  });
}

const patchSchema = z.object({
  action: z.enum(["send_now", "reschedule"]),
  sendAt: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare(
      "SELECT id FROM scheduled_messages WHERE id = ? AND user_id = ? AND status = 'pending'"
    )
    .get(id, user.id);

  if (!existing) {
    return NextResponse.json(
      { error: tErr("scheduledMessageNotFound") },
      { status: 404 }
    );
  }

  if (parsed.data.action === "send_now") {
    db.prepare(
      "UPDATE scheduled_messages SET send_at = ?, kind = 'scheduled' WHERE id = ? AND user_id = ?"
    ).run(new Date(Date.now() - 1000).toISOString(), id, user.id);
    await processDueScheduledMessages();
    return NextResponse.json({ ok: true });
  }

  if (!parsed.data.sendAt) {
    return NextResponse.json(
      { error: tErr("sendatIsRequiredToReschedule") },
      { status: 400 }
    );
  }
  const dt = new Date(parsed.data.sendAt);
  if (Number.isNaN(dt.getTime())) {
    return NextResponse.json({ error: tErr("invalidDate") }, { status: 400 });
  }

  db.prepare(
    "UPDATE scheduled_messages SET send_at = ?, kind = 'scheduled' WHERE id = ? AND user_id = ?"
  ).run(dt.toISOString(), id, user.id);

  return NextResponse.json({ ok: true, sendAt: dt.toISOString() });
}
