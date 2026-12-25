import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { archiveAllFromSender, listSubscriptions } from "@/lib/mail/subscriptions";
import { getErrorT } from "@/lib/i18n-errors";

// Senders of list mail (newsletters, offers, notifications) and how much they send.
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  return NextResponse.json({ subscriptions: listSubscriptions(getDb(), user.id) });
}

const bodySchema = z.object({
  sender: z.string().trim().min(3).max(254),
  action: z.literal("archive_all"),
});

// Clear a sender out of the inbox (everything from them goes to Archive).
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  }
  const moved = archiveAllFromSender(getDb(), user.id, parsed.data.sender);
  return NextResponse.json({ ok: true, moved });
}
