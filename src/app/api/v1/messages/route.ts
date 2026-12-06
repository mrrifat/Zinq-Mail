import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { authenticateApiKey } from "@/lib/api/keys";
import { sendEmail } from "@/lib/mail/sender";
import { dispatchWebhookEvent } from "@/lib/api/webhooks";

export async function GET(req: NextRequest) {
  const principal = authenticateApiKey(req, "mail:read");
  if (!principal) {
    return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const folder = searchParams.get("folder") || "inbox";
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || "25") || 25));

  const db = getDb();
  const messages = db
    .prepare(
      `SELECT id, thread_id, folder, from_email, from_name, to_emails, subject, snippet, is_read, created_at
       FROM messages
       WHERE user_id = ? AND folder = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(principal.userId, folder, limit) as Array<Record<string, unknown>>;

  return NextResponse.json({
    messages: messages.map((m) => ({
      ...m,
      to_emails: JSON.parse(String(m.to_emails || "[]")),
    })),
  });
}

const sendSchema = z.object({
  to: z.array(z.string().email()).min(1),
  cc: z.array(z.string().email()).default([]),
  bcc: z.array(z.string().email()).default([]),
  subject: z.string().max(300).default("(No subject)"),
  textBody: z.string().default(""),
  htmlBody: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const principal = authenticateApiKey(req, "mail:send");
  if (!principal) {
    return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid payload" },
      { status: 400 }
    );
  }

  const res = await sendEmail({
    senderUserId: principal.userId,
    fromEmail: principal.email,
    fromName: principal.name,
    to: parsed.data.to,
    cc: parsed.data.cc,
    bcc: parsed.data.bcc,
    subject: parsed.data.subject,
    textBody: parsed.data.textBody,
    htmlBody:
      parsed.data.htmlBody ||
      `<p>${parsed.data.textBody.replace(/\n/g, "<br/>")}</p>`,
  });

  void dispatchWebhookEvent(principal.userId, "message.sent", {
    messageId: res.messageId,
    to: parsed.data.to,
    subject: parsed.data.subject,
  }).catch(() => {});

  return NextResponse.json(res, { status: 201 });
}
