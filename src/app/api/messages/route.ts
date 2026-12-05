import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { sendEmail } from "@/lib/mail/sender";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const folder = searchParams.get("folder") || "inbox";
  const labelId = searchParams.get("labelId") || "";
  const sharedAliasId = searchParams.get("sharedAliasId") || "";
  const q = (searchParams.get("q") || "").trim();

  const db = getDb();

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (sharedAliasId) {
    const member = db
      .prepare(
        "SELECT 1 FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?"
      )
      .get(sharedAliasId, user.id);
    if (!member) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    conditions.push("m.shared_alias_id = ?");
    params.push(sharedAliasId);
    conditions.push("m.folder NOT IN ('trash', 'spam')");
  } else {
    conditions.push("m.user_id = ?");
    conditions.push("m.shared_alias_id = ''");
    params.push(user.id);

    if (labelId) {
      conditions.push(
        "EXISTS (SELECT 1 FROM message_labels ml WHERE ml.message_id = m.id AND ml.label_id = ?)"
      );
      params.push(labelId);
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else if (folder === "starred") {
      conditions.push("m.is_starred = 1");
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else if (folder === "all") {
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else {
      conditions.push("m.folder = ?");
      params.push(folder);
    }
  }

  if (q) {
    conditions.push(
      "(m.subject LIKE ? OR m.from_email LIKE ? OR m.from_name LIKE ? OR m.to_emails LIKE ? OR m.text_body LIKE ?)"
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }

  const whereClause = conditions.join(" AND ");
  const messages = db
    .prepare(
      `SELECT
        m.id, m.thread_id, m.folder, m.from_email, m.from_name,
        m.to_emails, m.cc_emails, m.subject, m.snippet,
        m.is_read, m.is_starred, m.created_at,
        (SELECT COUNT(*) FROM attachments a WHERE a.message_id = m.id) as attachment_count
       FROM messages m
       WHERE ${whereClause}
       ORDER BY m.created_at DESC
       LIMIT 100`
    )
    .all(...params) as Array<{
    id: string;
    thread_id: string;
    folder: string;
    from_email: string;
    from_name: string;
    to_emails: string;
    cc_emails: string;
    subject: string;
    snippet: string;
    is_read: number;
    is_starred: number;
    created_at: string;
    attachment_count: number;
  }>;

  // Fetch labels for these messages
  const msgIds = messages.map((m) => m.id);
  const labelsByMsg: Record<
    string,
    Array<{ id: string; name: string; color: string }>
  > = {};

  if (msgIds.length > 0) {
    const placeholders = msgIds.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT ml.message_id, l.id, l.name, l.color
         FROM message_labels ml
         JOIN labels l ON l.id = ml.label_id
         WHERE ml.message_id IN (${placeholders})`
      )
      .all(...msgIds) as Array<{
      message_id: string;
      id: string;
      name: string;
      color: string;
    }>;

    for (const r of rows) {
      if (!labelsByMsg[r.message_id]) labelsByMsg[r.message_id] = [];
      labelsByMsg[r.message_id].push({ id: r.id, name: r.name, color: r.color });
    }
  }

  // Unread counts per folder
  const countRows = db
    .prepare(
      `SELECT folder, COUNT(*) as total, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) as unread
       FROM messages
       WHERE user_id = ?
       GROUP BY folder`
    )
    .all(user.id) as Array<{ folder: string; total: number; unread: number }>;

  const starredCount = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM messages WHERE user_id = ? AND is_starred = 1 AND folder NOT IN ('trash', 'spam')"
      )
      .get(user.id) as { c: number }
  ).c;

  const counts: Record<string, { total: number; unread: number }> = {};
  for (const r of countRows) {
    counts[r.folder] = { total: r.total, unread: r.unread || 0 };
  }
  counts.starred = { total: starredCount, unread: 0 };

  return NextResponse.json({
    messages: messages.map((m) => ({
      ...m,
      to_emails: JSON.parse(m.to_emails || "[]"),
      cc_emails: JSON.parse(m.cc_emails || "[]"),
      labels: labelsByMsg[m.id] || [],
    })),
    counts,
  });
}

const sendSchema = z.object({
  to: z.array(z.string().email()).default([]),
  cc: z.array(z.string().email()).default([]),
  bcc: z.array(z.string().email()).default([]),
  subject: z.string().max(300).default(""),
  textBody: z.string().default(""),
  htmlBody: z.string().default(""),
  inReplyTo: z.string().optional(),
  threadId: z.string().optional(),
  isDraft: z.boolean().optional(),
  draftId: z.string().optional(),
  attachments: z
    .array(
      z.object({
        filename: z.string(),
        contentType: z.string(),
        size: z.number(),
        contentBase64: z.string(),
      })
    )
    .optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid email payload" },
        { status: 400 }
      );
    }

    const db = getDb();
    const data = parsed.data;

    if (data.isDraft) {
      const draftId = data.draftId || crypto.randomUUID();
      const snippet = (
        data.textBody.trim() ||
        data.htmlBody.replace(/<[^>]+>/g, " ").trim()
      ).slice(0, 140);

      if (data.draftId) {
        db.prepare(
          `UPDATE messages
           SET to_emails = ?, cc_emails = ?, bcc_emails = ?, subject = ?, snippet = ?, text_body = ?, html_body = ?
           WHERE id = ? AND user_id = ? AND folder = 'drafts'`
        ).run(
          JSON.stringify(data.to),
          JSON.stringify(data.cc),
          JSON.stringify(data.bcc),
          data.subject || "(No subject)",
          snippet,
          data.textBody,
          data.htmlBody,
          draftId,
          user.id
        );
      } else {
        db.prepare(
          `INSERT INTO messages (
            id, user_id, thread_id, folder, from_email, from_name,
            to_emails, cc_emails, bcc_emails, subject, snippet,
            text_body, html_body, is_read, is_starred
          ) VALUES (?, ?, ?, 'drafts', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`
        ).run(
          draftId,
          user.id,
          data.threadId || crypto.randomUUID(),
          user.email,
          user.name,
          JSON.stringify(data.to),
          JSON.stringify(data.cc),
          JSON.stringify(data.bcc),
          data.subject || "(No subject)",
          snippet,
          data.textBody,
          data.htmlBody
        );
      }

      return NextResponse.json({ draftId });
    }

    if (data.to.length === 0) {
      return NextResponse.json(
        { error: "Please specify at least one recipient" },
        { status: 400 }
      );
    }

    // If sending from an existing draft, remove the draft
    if (data.draftId) {
      db.prepare(
        "DELETE FROM messages WHERE id = ? AND user_id = ? AND folder = 'drafts'"
      ).run(data.draftId, user.id);
    }

    const result = await sendEmail({
      senderUserId: user.id,
      fromEmail: user.email,
      fromName: user.name,
      to: data.to,
      cc: data.cc,
      bcc: data.bcc,
      subject: data.subject || "(No subject)",
      textBody: data.textBody,
      htmlBody: data.htmlBody || `<p>${data.textBody.replace(/\n/g, "<br/>")}</p>`,
      inReplyTo: data.inReplyTo,
      threadId: data.threadId,
      attachments: data.attachments,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("[Send Mail Error]", err);
    return NextResponse.json(
      { error: "Failed to send email" },
      { status: 500 }
    );
  }
}
