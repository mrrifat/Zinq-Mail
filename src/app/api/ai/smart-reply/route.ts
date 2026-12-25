import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { generateSmartReplies } from "@/lib/ai/assistant";
import { getErrorT } from "@/lib/i18n-errors";

const reqSchema = z.object({
  messageId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = reqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("messageidRequired") }, { status: 400 });
  }

  const db = getDb();
  const msg = db
    .prepare(
      "SELECT id, from_name, from_email, subject, text_body, html_body FROM messages WHERE id = ? AND user_id = ?"
    )
    .get(parsed.data.messageId, user.id) as
    | {
        id: string;
        html_body: string;
        from_name: string;
        from_email: string;
        subject: string;
        text_body: string;
      }
    | undefined;

  if (!msg) {
    return NextResponse.json({ error: tErr("messageNotFound") }, { status: 404 });
  }

  const result = await generateSmartReplies(msg, user);
  return NextResponse.json(result);
}
