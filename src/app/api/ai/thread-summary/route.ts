import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { summarizeConversation } from "@/lib/ai/assistant";
import { getErrorT } from "@/lib/i18n-errors";

const reqSchema = z.object({ messageId: z.string().min(1).max(200) });

/** Key points and open actions of one conversation in the signed-in person's own mailbox. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const parsed = reqSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("messageidRequired") }, { status: 400 });
  }
  const result = await summarizeConversation(user, parsed.data.messageId);
  if (result.status === "not_found") {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }
  return NextResponse.json(result);
}
