import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { permanentlyDeleteMessage } from "@/lib/mail/message-cleanup";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();

  const msg = db
    .prepare(
      `SELECT m.* FROM messages m
       WHERE m.id = ? AND (
         m.user_id = ? OR (
           m.shared_alias_id != '' AND EXISTS (
             SELECT 1 FROM shared_inbox_members sim
             WHERE sim.alias_id = m.shared_alias_id AND sim.user_id = ?
           )
         )
       )`
    )
    .get(id, user.id, user.id) as Record<string, unknown> | undefined;

  if (!msg) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }

  // Mark as read automatically when opened
  if (msg.is_read === 0) {
    db.prepare("UPDATE messages SET is_read = 1 WHERE id = ?").run(id);
    msg.is_read = 1;
  }

  const attachments = db
    .prepare(
      "SELECT id, filename, content_type, size FROM attachments WHERE message_id = ?"
    )
    .all(id);

  const labels = db
    .prepare(
      `SELECT l.id, l.name, l.color
       FROM message_labels ml
       JOIN labels l ON l.id = ml.label_id
       WHERE ml.message_id = ?`
    )
    .all(id);

  const threadMessages = db
    .prepare(
      `SELECT id, from_email, from_name, to_emails, cc_emails, subject, text_body, html_body, created_at, message_id_header, auth_spf, auth_dkim, auth_dmarc, spam_score
       FROM messages
       WHERE thread_id = ? AND user_id = ? AND folder != 'trash'
       ORDER BY created_at ASC`
    )
    .all(msg.thread_id as string, user.id) as Array<Record<string, unknown>>;

  return NextResponse.json({
    message: {
      ...msg,
      to_emails: JSON.parse((msg.to_emails as string) || "[]"),
      cc_emails: JSON.parse((msg.cc_emails as string) || "[]"),
      bcc_emails: JSON.parse((msg.bcc_emails as string) || "[]"),
      attachments,
      labels,
    },
    thread: threadMessages.map((t) => ({
      ...t,
      to_emails: JSON.parse((t.to_emails as string) || "[]"),
      cc_emails: JSON.parse((t.cc_emails as string) || "[]"),
    })),
  });
}

const patchSchema = z.object({
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  folder: z
    .enum(["inbox", "sent", "drafts", "spam", "trash", "archive"])
    .optional(),
  addLabelId: z.string().optional(),
  removeLabelId: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM messages WHERE id = ? AND user_id = ?")
    .get(id, user.id);

  if (!existing) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }

  const { isRead, isStarred, folder, addLabelId, removeLabelId } = parsed.data;

  if (typeof isRead === "boolean") {
    db.prepare("UPDATE messages SET is_read = ? WHERE id = ?").run(
      isRead ? 1 : 0,
      id
    );
  }
  if (typeof isStarred === "boolean") {
    db.prepare("UPDATE messages SET is_starred = ? WHERE id = ?").run(
      isStarred ? 1 : 0,
      id
    );
  }
  if (folder) {
    db.prepare("UPDATE messages SET folder = ? WHERE id = ?").run(folder, id);
  }
  if (addLabelId) {
    db.prepare(
      "INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)"
    ).run(id, addLabelId);
  }
  if (removeLabelId) {
    db.prepare(
      "DELETE FROM message_labels WHERE message_id = ? AND label_id = ?"
    ).run(id, removeLabelId);
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();
  const blob = getBlobStorage();
  const result = await permanentlyDeleteMessage(db, blob, id, user.id);
  if (!result.deleted) {
    return NextResponse.json(
      { error: result.reason || "Cannot delete message" },
      { status: result.reason?.includes("Legal Hold") ? 403 : 404 }
    );
  }
  return NextResponse.json({ ok: true });
}
