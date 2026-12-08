import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { emailTextForTranslation, translateEmailContent } from "@/lib/i18n/translate";

const translateSchema = z.object({
  targetLang: z.string().min(2).max(12),
  sourceLang: z.string().min(2).max(12).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const db = getDb();
  const msg = db
    .prepare(
      `SELECT m.id, m.user_id, m.shared_alias_id, m.subject, m.text_body, m.html_body
       FROM messages m
       WHERE m.id = ?`
    )
    .get(id) as
    | {
        id: string;
        user_id: string;
        shared_alias_id: string;
        subject: string;
        text_body: string;
        html_body: string;
      }
    | undefined;

  if (!msg) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }

  let allowed = msg.user_id === user.id;
  if (!allowed && msg.shared_alias_id) {
    const member = db
      .prepare(
        "SELECT 1 FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?"
      )
      .get(msg.shared_alias_id, user.id);
    allowed = Boolean(member);
  }
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const parsed = translateSchema.parse(await req.json());
    const plainBody = emailTextForTranslation(msg.text_body, msg.html_body);

    const translated = await translateEmailContent({
      subject: msg.subject || "",
      textBody: plainBody,
      targetLang: parsed.targetLang,
      sourceLang: parsed.sourceLang,
    });

    return NextResponse.json(translated);
  } catch (err) {
    console.error("[translate]", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Translation is not available right now. Please try again later." },
      { status: 503 }
    );
  }
}
