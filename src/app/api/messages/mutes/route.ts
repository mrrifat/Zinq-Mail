import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { notifyMailboxChange } from "@/lib/mail/imap-store";
import { listMutedThreadIds, setThreadMuted, THREAD_NOT_FOUND } from "@/lib/mail/mutes";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** The signed-in person's muted conversations (thread ids). */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  return NextResponse.json({ threadIds: listMutedThreadIds(getDb(), user.id) });
}

const schema = z.object({ threadId: z.string().min(1).max(200), muted: z.boolean() });

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  const db = getDb();
  const error = setThreadMuted(db, user.id, parsed.data.threadId, parsed.data.muted);
  if (error) {
    if (error === THREAD_NOT_FOUND) {
      return NextResponse.json({ error: tErr("conversationNotFound") }, { status: 404 });
    }
    return NextResponse.json({ error: translateErrorText(tErr, error) }, { status: 400 });
  }
  if (parsed.data.muted) {
    notifyMailboxChange(user.id, "inbox");
    notifyMailboxChange(user.id, "archive");
  }
  return NextResponse.json({ ok: true, threadIds: listMutedThreadIds(db, user.id) });
}
