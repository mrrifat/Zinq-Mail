import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  MAX_TRANSLATE_HTML_CHARS,
  detectLanguage,
  emailTextForTranslation,
  translateEmailContent,
} from "@/lib/i18n/translate";

const translateSchema = z.object({
  targetLang: z.string().min(2).max(12),
  sourceLang: z.string().min(2).max(12).optional(),
});

type MessageRow = {
  id: string;
  user_id: string;
  shared_alias_id: string;
  subject: string;
  text_body: string;
  html_body: string;
};

/** The message, only when the caller owns it or is a member of its shared inbox. */
function loadOwnMessage(id: string, userId: string): MessageRow | "missing" | "forbidden" {
  const db = getDb();
  const msg = db
    .prepare(
      `SELECT m.id, m.user_id, m.shared_alias_id, m.subject, m.text_body, m.html_body
       FROM messages m
       WHERE m.id = ?`
    )
    .get(id) as MessageRow | undefined;
  if (!msg) return "missing";
  if (msg.user_id === userId) return msg;
  if (msg.shared_alias_id) {
    const member = db
      .prepare("SELECT 1 FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?")
      .get(msg.shared_alias_id, userId);
    if (member) return msg;
  }
  return "forbidden";
}

function deny(result: "missing" | "forbidden") {
  return result === "missing"
    ? NextResponse.json({ error: "Message not found" }, { status: 404 })
    : NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

/** Which language the email is written in, so webmail can offer to translate it. */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const msg = loadOwnMessage(id, user.id);
  if (typeof msg === "string") return deny(msg);
  const detected = await detectLanguage(
    `${msg.subject || ""}\n${emailTextForTranslation(msg.text_body, msg.html_body)}`
  );
  return NextResponse.json({ detected });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const msg = loadOwnMessage(id, user.id);
  if (typeof msg === "string") return deny(msg);

  try {
    const parsed = translateSchema.parse(await req.json());
    const plainBody = emailTextForTranslation(msg.text_body, msg.html_body);
    const html = msg.html_body?.trim();

    const translated = await translateEmailContent({
      subject: msg.subject || "",
      textBody: plainBody,
      htmlBody: html && html.length <= MAX_TRANSLATE_HTML_CHARS ? html : undefined,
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
