import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { classifyMessageAiSignals } from "@/lib/ai/assistant";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, thread_id, folder, from_email, from_name, to_emails, cc_emails,
              subject, snippet, text_body, html_body, is_read, is_starred, created_at
       FROM messages
       WHERE user_id = ? AND folder = 'inbox'
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .all(user.id) as Array<Record<string, unknown>>;

  const scored = rows
    .map((m) => {
      const sig = classifyMessageAiSignals({
        from_email: String(m.from_email || ""),
        subject: String(m.subject || ""),
        text_body: String(m.text_body || ""),
        html_body: String(m.html_body || ""),
      });
      return {
        id: m.id,
        thread_id: m.thread_id,
        folder: m.folder,
        from_email: m.from_email,
        from_name: m.from_name,
        to_emails: JSON.parse(String(m.to_emails || "[]")),
        cc_emails: JSON.parse(String(m.cc_emails || "[]")),
        subject: m.subject,
        snippet: m.snippet,
        is_read: m.is_read,
        is_starred: m.is_starred,
        created_at: m.created_at,
        priority_score: sig.priorityScore,
        is_newsletter: sig.isNewsletter,
        attachment_count: 0,
        labels: [],
      };
    })
    .filter((m) => m.priority_score >= 60)
    .sort((a, b) => b.priority_score - a.priority_score);

  return NextResponse.json({ messages: scored });
}
