import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { permanentlyDeleteMessage } from "@/lib/mail/message-cleanup";
import { notifyMailboxChange } from "@/lib/mail/imap-store";
import { assessMessageRisk } from "@/lib/mail/phishing";
import { getSmimeResults } from "@/lib/mail/smime";
import { learnFromMove } from "@/lib/mail/spam-learn";
import { getMessageUnsubscribeInfo } from "@/lib/mail/unsubscribe";
import { getSharedThreadCollab } from "@/lib/mail/shared-collab";
import { resolveSenderBrandLogo } from "@/lib/branding";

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
      `SELECT id, from_email, from_name, to_emails, cc_emails, subject, text_body, html_body, created_at, message_id_header, auth_spf, auth_dkim, auth_dmarc, spam_score, spam_reasons, folder
       FROM messages
       WHERE thread_id = ? AND user_id = ? AND folder != 'trash'
       ORDER BY created_at ASC`
    )
    .all(msg.thread_id as string, user.id) as Array<Record<string, unknown>>;

  // Phishing warning and S/MIME status for every message shown.
  const ownDomains = new Set<string>([(user.email.split("@")[1] || "").toLowerCase()]);
  for (const d of db
    .prepare("SELECT name FROM domains WHERE org_id = ? AND org_id != ''")
    .all(user.org_id || "") as Array<{ name: string }>) {
    ownDomains.add(d.name.toLowerCase());
  }
  const parseReasons = (v: unknown): string[] => {
    try {
      const r = JSON.parse(String(v || "[]"));
      return Array.isArray(r) ? r.map(String) : [];
    } catch {
      return [];
    }
  };
  const riskOf = (m: Record<string, unknown>) =>
    assessMessageRisk({
      fromEmail: String(m.from_email || ""),
      fromName: String(m.from_name || ""),
      authSpf: m.auth_spf as string | null,
      authDkim: m.auth_dkim as string | null,
      authDmarc: m.auth_dmarc as string | null,
      folder: String(m.folder || msg.folder || "inbox"),
      ownDomains: Array.from(ownDomains),
      spamReasons: parseReasons(m.spam_reasons),
    });
  const smime = getSmimeResults(db, Array.from(new Set([id, ...threadMessages.map((t) => String(t.id))])));
  const unsubscribe = getMessageUnsubscribeInfo(db, {
    userId: user.id,
    messageId: id,
    fromEmail: String(msg.from_email || ""),
    htmlBody: String(msg.html_body || ""),
    textBody: String(msg.text_body || ""),
  });
  const sharedAliasId = String(msg.shared_alias_id || "");
  const sharedCollab = sharedAliasId
    ? getSharedThreadCollab(db, sharedAliasId, String(msg.thread_id || ""))
    : null;

  return NextResponse.json({
    message: {
      ...msg,
      risk: riskOf(msg),
      smime: smime.get(id) || null,
      unsubscribe,
      to_emails: JSON.parse((msg.to_emails as string) || "[]"),
      cc_emails: JSON.parse((msg.cc_emails as string) || "[]"),
      bcc_emails: JSON.parse((msg.bcc_emails as string) || "[]"),
      attachments,
      labels,
    },
    sharedCollab,
    senderBrandLogo: resolveSenderBrandLogo(db, String(msg.from_email || "")),
    thread: threadMessages.map((t) => ({
      ...t,
      risk: riskOf(t),
      smime: smime.get(String(t.id)) || null,
      to_emails: JSON.parse((t.to_emails as string) || "[]"),
      cc_emails: JSON.parse((t.cc_emails as string) || "[]"),
    })),
  });
}

const patchSchema = z.object({
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  folder: z
    .enum(["inbox", "sent", "drafts", "spam", "trash", "archive", "snoozed"])
    .optional(),
  addLabelId: z.string().optional(),
  removeLabelId: z.string().optional(),
  snoozedUntil: z.string().nullable().optional(),
  remindAt: z.string().nullable().optional(),
  reminderNote: z.string().max(240).optional(),
  dismissReminder: z.boolean().optional(),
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
    .prepare("SELECT id, folder, raw_storage_key FROM messages WHERE id = ? AND user_id = ?")
    .get(id, user.id) as { id: string; folder: string; raw_storage_key: string | null } | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }

  const {
    isRead,
    isStarred,
    folder,
    addLabelId,
    removeLabelId,
    snoozedUntil,
    remindAt,
    reminderNote,
    dismissReminder,
  } = parsed.data;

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
    // "Mark as spam" / "Not spam" teaches the spam filter.
    learnFromMove(existing.raw_storage_key, existing.folder, folder);
    if (folder !== "snoozed") {
      db.prepare("UPDATE messages SET snoozed_until = '' WHERE id = ?").run(id);
    }
  }
  if (snoozedUntil !== undefined) {
    if (snoozedUntil === null || snoozedUntil === "") {
      db.prepare(
        "UPDATE messages SET folder = 'inbox', snoozed_until = '' WHERE id = ?"
      ).run(id);
    } else {
      const dt = new Date(snoozedUntil);
      if (Number.isNaN(dt.getTime())) {
        return NextResponse.json({ error: "Invalid snooze date" }, { status: 400 });
      }
      db.prepare(
        "UPDATE messages SET folder = 'snoozed', snoozed_until = ? WHERE id = ?"
      ).run(dt.toISOString(), id);
    }
  }
  if (remindAt !== undefined) {
    if (remindAt === null || remindAt === "") {
      db.prepare(
        "UPDATE messages SET remind_at = '', reminder_note = '', reminder_triggered = 0 WHERE id = ?"
      ).run(id);
    } else {
      const dt = new Date(remindAt);
      if (Number.isNaN(dt.getTime())) {
        return NextResponse.json({ error: "Invalid reminder date" }, { status: 400 });
      }
      db.prepare(
        "UPDATE messages SET remind_at = ?, reminder_note = ?, reminder_triggered = 0 WHERE id = ?"
      ).run(dt.toISOString(), (reminderNote || "").trim(), id);
    }
  }
  if (dismissReminder) {
    db.prepare(
      "UPDATE messages SET reminder_triggered = 1, remind_at = '', reminder_note = '' WHERE id = ?"
    ).run(id);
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

  // Tell connected mail apps (IMAP IDLE) right away instead of on their next poll.
  const after = db
    .prepare("SELECT folder FROM messages WHERE id = ?")
    .get(id) as { folder: string } | undefined;
  notifyMailboxChange(user.id, existing.folder);
  if (after && after.folder !== existing.folder) {
    notifyMailboxChange(user.id, after.folder);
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
