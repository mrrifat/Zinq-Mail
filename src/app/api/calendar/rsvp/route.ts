import { isAttachmentSealed } from "@/lib/crypto/zk";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import {
  buildIcsReply,
  eventToIcs,
  parseIcsInvite,
  type RsvpPartstat,
} from "@/lib/dav/ical";
import { getBlobStorage } from "@/lib/storage/blob";
import { sendEmail } from "@/lib/mail/sender";

let ensured = false;
function ensureRsvpTable() {
  if (ensured) return;
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS calendar_invite_responses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      event_uid TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cal_rsvp_user_uid
      ON calendar_invite_responses(user_id, event_uid);
  `);
  ensured = true;
}

async function loadUserIcsAttachment(attachmentId: string, userId: string) {
  const db = getDb();
  const att = db
    .prepare(
      `SELECT a.id, a.filename, a.content_type, a.storage_key, a.content_base64,
              m.subject, m.message_id_header, m.thread_id
       FROM attachments a
       JOIN messages m ON m.id = a.message_id
       WHERE a.id = ? AND m.user_id = ?`
    )
    .get(attachmentId, userId) as
    | {
        id: string;
        filename: string;
        content_type: string;
        storage_key: string;
        content_base64: string;
        subject: string;
        message_id_header: string;
        thread_id: string;
      }
    | undefined;

  if (!att) return null;
  // Zero-knowledge mailbox: the invite file is encrypted.
  if (isAttachmentSealed(db, att.id)) return null;

  let buffer: Buffer | null = null;
  if (att.storage_key) {
    buffer = await getBlobStorage().get(att.storage_key);
  }
  if (!buffer && att.content_base64) {
    buffer = Buffer.from(att.content_base64, "base64");
  }
  if (!buffer) return null;

  return { att, icsText: buffer.toString("utf8") };
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const attachmentId = new URL(req.url).searchParams.get("attachmentId") || "";
  if (!attachmentId) {
    return NextResponse.json({ error: "attachmentId required" }, { status: 400 });
  }

  const loaded = await loadUserIcsAttachment(attachmentId, user.id);
  if (!loaded) {
    return NextResponse.json({ error: "Invite not found" }, { status: 404 });
  }

  const invite = parseIcsInvite(loaded.icsText);
  if (!invite.uid) {
    return NextResponse.json({ error: "Invalid calendar invite" }, { status: 400 });
  }

  ensureRsvpTable();
  const db = getDb();
  const rsvpRow = db
    .prepare(
      "SELECT status FROM calendar_invite_responses WHERE user_id = ? AND event_uid = ?"
    )
    .get(user.id, invite.uid) as { status: string } | undefined;

  const calRow = db
    .prepare("SELECT id FROM calendar_events WHERE user_id = ? AND uid = ?")
    .get(user.id, invite.uid) as { id: string } | undefined;

  const attendeeMatch = invite.attendees.find(
    (a) => a.email === user.email.toLowerCase()
  );
  const fallbackStatus =
    attendeeMatch?.partstat === "ACCEPTED"
      ? "accepted"
      : attendeeMatch?.partstat === "TENTATIVE"
      ? "tentative"
      : attendeeMatch?.partstat === "DECLINED"
      ? "declined"
      : null;

  return NextResponse.json({
    invite,
    myStatus: rsvpRow?.status ?? fallbackStatus,
    inCalendar: Boolean(calRow),
  });
}

const rsvpSchema = z.object({
  attachmentId: z.string().min(1),
  status: z.enum(["accepted", "tentative", "declined"]),
  sendReply: z.boolean().default(true),
});

const PARTSTAT_MAP: Record<"accepted" | "tentative" | "declined", RsvpPartstat> = {
  accepted: "ACCEPTED",
  tentative: "TENTATIVE",
  declined: "DECLINED",
};

const LABEL_MAP: Record<"accepted" | "tentative" | "declined", string> = {
  accepted: "Accepted",
  tentative: "Tentative",
  declined: "Declined",
};

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = rsvpSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid RSVP request" },
      { status: 400 }
    );
  }

  const loaded = await loadUserIcsAttachment(parsed.data.attachmentId, user.id);
  if (!loaded) {
    return NextResponse.json({ error: "Invite not found" }, { status: 404 });
  }

  const invite = parseIcsInvite(loaded.icsText);
  if (!invite.uid) {
    return NextResponse.json({ error: "Invalid calendar invite" }, { status: 400 });
  }

  ensureRsvpTable();
  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO calendar_invite_responses (id, user_id, event_uid, status, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, event_uid) DO UPDATE SET
       status = excluded.status,
       updated_at = excluded.updated_at`
  ).run(crypto.randomUUID(), user.id, invite.uid, parsed.data.status, now);

  if (parsed.data.status === "declined") {
    db.prepare("DELETE FROM calendar_events WHERE user_id = ? AND uid = ?").run(
      user.id,
      invite.uid
    );
  } else {
    const cal = ensureDefaultCalendar(user.id);
    const existing = db
      .prepare("SELECT id FROM calendar_events WHERE user_id = ? AND uid = ?")
      .get(user.id, invite.uid) as { id: string } | undefined;

    const eventId = existing?.id || crypto.randomUUID();
    const etag = crypto.randomBytes(8).toString("hex");
    const icsRaw = eventToIcs({
      id: eventId,
      uid: invite.uid,
      summary: invite.summary,
      description: invite.description,
      location: invite.location,
      start_at: invite.start_at,
      end_at: invite.end_at,
      all_day: invite.all_day ? 1 : 0,
    });

    if (existing) {
      db.prepare(
        `UPDATE calendar_events
         SET summary = ?, description = ?, location = ?, start_at = ?, end_at = ?, all_day = ?, ics_raw = ?, etag = ?
         WHERE id = ? AND user_id = ?`
      ).run(
        invite.summary,
        invite.description,
        invite.location,
        invite.start_at,
        invite.end_at,
        invite.all_day ? 1 : 0,
        icsRaw,
        etag,
        existing.id,
        user.id
      );
    } else {
      db.prepare(
        `INSERT INTO calendar_events (
          id, calendar_id, user_id, uid, summary, description, location, start_at, end_at, all_day, ics_raw, etag
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        eventId,
        cal.id,
        user.id,
        invite.uid,
        invite.summary,
        invite.description,
        invite.location,
        invite.start_at,
        invite.end_at,
        invite.all_day ? 1 : 0,
        icsRaw,
        etag
      );
    }
  }

  let replied = false;
  if (
    parsed.data.sendReply &&
    invite.organizerEmail &&
    invite.organizerEmail !== user.email.toLowerCase()
  ) {
    const replyIcs = buildIcsReply({
      uid: invite.uid,
      summary: invite.summary,
      start_at: invite.start_at,
      end_at: invite.end_at,
      organizerEmail: invite.organizerEmail,
      attendeeEmail: user.email,
      attendeeName: user.name,
      partstat: PARTSTAT_MAP[parsed.data.status],
    });
    const replyBuf = Buffer.from(replyIcs, "utf8");
    const statusLabel = LABEL_MAP[parsed.data.status];
    try {
      await sendEmail({
        senderUserId: user.id,
        fromEmail: user.email,
        fromName: user.name,
        to: [invite.organizerEmail],
        subject: `${statusLabel}: ${invite.summary}`,
        textBody: `${user.name || user.email} ${statusLabel.toLowerCase()} your invitation to "${invite.summary}".`,
        htmlBody: `<p><strong>${user.name || user.email}</strong> ${statusLabel.toLowerCase()} your invitation to <em>${invite.summary}</em>.</p>`,
        inReplyTo: loaded.att.message_id_header || undefined,
        threadId: loaded.att.thread_id || undefined,
        attachments: [
          {
            filename: "invite.ics",
            contentType: "text/calendar; method=REPLY; charset=UTF-8",
            size: replyBuf.length,
            contentBase64: replyBuf.toString("base64"),
          },
        ],
      });
      replied = true;
    } catch {
      // Calendar update still succeeded even if outbound reply failed
      replied = false;
    }
  }

  return NextResponse.json({
    ok: true,
    status: parsed.data.status,
    replied,
  });
}
