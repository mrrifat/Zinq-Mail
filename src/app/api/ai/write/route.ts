import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { aiBlockReason } from "@/lib/ai/provider";
import { rewriteEmailText, writeEmailDraft } from "@/lib/ai/assistant";
import { getErrorT } from "@/lib/i18n-errors";

const schema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("write"),
    instruction: z.string().trim().min(3).max(1000),
    tone: z.enum(["friendly", "professional", "short"]).default("friendly"),
    subject: z.string().max(300).default(""),
    replyContext: z.string().max(20000).default(""),
    currentDraft: z.string().max(20000).default(""),
  }),
  z.object({
    mode: z.literal("rewrite"),
    text: z.string().trim().min(2).max(20000),
    action: z.enum(["improve", "shorter", "formal", "friendly", "fix"]),
  }),
]);

const BLOCK_MESSAGES: Record<string, string> = {
  not_configured: "AI writing isn't available on this server.",
  not_opted_in: "Turn on AI help to use the writer.",
  zero_knowledge: "AI writing is off because this mailbox uses zero-knowledge encryption.",
  monthly_budget: "AI writing is paused for now. Please try again later.",
  user_daily_limit: "You've reached today's AI limit. Please try again tomorrow.",
  org_daily_limit: "Your organisation has reached today's AI limit. Please try again tomorrow.",
};

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("writeAFewWordsAboutWhat") }, { status: 400 });
  }

  const reason = aiBlockReason(user);
  if (reason) {
    return NextResponse.json({ error: BLOCK_MESSAGES[reason], reason }, { status: 409 });
  }

  if (parsed.data.mode === "write") {
    const result = await writeEmailDraft(user, parsed.data);
    if (!result) {
      return NextResponse.json({ error: tErr("theWriterCouldnTAnswerJust") }, { status: 502 });
    }
    return NextResponse.json(result);
  }

  const text = await rewriteEmailText(user, parsed.data.text, parsed.data.action);
  if (!text) {
    return NextResponse.json({ error: tErr("theWriterCouldnTAnswerJust") }, { status: 502 });
  }
  return NextResponse.json({ body: text });
}
