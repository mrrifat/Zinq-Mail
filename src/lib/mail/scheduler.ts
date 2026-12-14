import { canSendAsDelegate } from "./delegation";
import { canSendAs } from "./mail-auth";
import crypto from "node:crypto";
import { getDb } from "../db";
import { sendEmail } from "./sender";
import { recordContactInteraction } from "../contacts";

export interface ScheduleInput {
  userId: string;
  fromEmail: string;
  fromName: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  inReplyTo?: string;
  threadId?: string;
  attachments?: Array<{
    filename: string;
    contentType: string;
    size: number;
    contentBase64: string;
  }>;
  sendAt: string;
  kind: "scheduled" | "undo";
}

export function scheduleOutgoingMessage(input: ScheduleInput): {
  id: string;
  sendAt: string;
  kind: "scheduled" | "undo";
} {
  const db = getDb();
  const id = crypto.randomUUID();
  const sendAtIso = new Date(input.sendAt).toISOString();

  db.prepare(
    `INSERT INTO scheduled_messages (
      id, user_id, from_email, from_name, to_emails, cc_emails, bcc_emails,
      subject, text_body, html_body, in_reply_to, thread_id, attachments_json,
      send_at, kind, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
  ).run(
    id,
    input.userId,
    input.fromEmail,
    input.fromName,
    JSON.stringify(input.to),
    JSON.stringify(input.cc),
    JSON.stringify(input.bcc),
    input.subject || "(No subject)",
    input.textBody,
    input.htmlBody,
    input.inReplyTo || "",
    input.threadId || "",
    JSON.stringify(input.attachments || []),
    sendAtIso,
    input.kind
  );

  return { id, sendAt: sendAtIso, kind: input.kind };
}

export function cancelScheduledMessage(
  userId: string,
  id: string
): {
  cancelled: boolean;
  message?: {
    to: string[];
    cc: string[];
    bcc: string[];
    subject: string;
    textBody: string;
    fromEmail: string;
    inReplyTo: string;
    threadId: string;
  };
} {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT * FROM scheduled_messages WHERE id = ? AND user_id = ? AND status = 'pending'"
    )
    .get(id, userId) as Record<string, unknown> | undefined;

  if (!row) return { cancelled: false };

  const res = db
    .prepare(
      "UPDATE scheduled_messages SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending'"
    )
    .run(id, userId);

  if (res.changes === 0) return { cancelled: false };

  return {
    cancelled: true,
    message: {
      to: JSON.parse((row.to_emails as string) || "[]"),
      cc: JSON.parse((row.cc_emails as string) || "[]"),
      bcc: JSON.parse((row.bcc_emails as string) || "[]"),
      subject: (row.subject as string) || "",
      textBody: (row.text_body as string) || "",
      fromEmail: (row.from_email as string) || "",
      inReplyTo: (row.in_reply_to as string) || "",
      threadId: (row.thread_id as string) || "",
    },
  };
}

let processingLock = false;

export async function processDueScheduledMessages(limit = 20): Promise<number> {
  if (processingLock) return 0;
  processingLock = true;
  let sentCount = 0;

  try {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const dueRows = db
      .prepare(
        `SELECT * FROM scheduled_messages
         WHERE status = 'pending' AND send_at <= ?
         ORDER BY send_at ASC
         LIMIT ?`
      )
      .all(nowIso, limit) as Array<Record<string, unknown>>;

    for (const row of dueRows) {
      const id = row.id as string;
      // Claim atomically
      const claim = db
        .prepare(
          "UPDATE scheduled_messages SET status = 'sending' WHERE id = ? AND status = 'pending'"
        )
        .run(id);
      if (claim.changes === 0) continue;

      try {
        const to = JSON.parse((row.to_emails as string) || "[]") as string[];
        const cc = JSON.parse((row.cc_emails as string) || "[]") as string[];
        const bcc = JSON.parse((row.bcc_emails as string) || "[]") as string[];
        const attachments = JSON.parse(
          (row.attachments_json as string) || "[]"
        ) as Array<{
          filename: string;
          contentType: string;
          size: number;
          contentBase64: string;
        }>;

        // Permission to send as this address may have been taken away since it was scheduled.
        const sender = db
          .prepare("SELECT id, email, status FROM users WHERE id = ?")
          .get(row.user_id as string) as { id: string; email: string; status: string } | undefined;
        const fromNow = String(row.from_email || "");
        if (
          !sender ||
          sender.status !== "active" ||
          !(canSendAs(db, sender.id, sender.email, fromNow) || canSendAsDelegate(db, sender.id, fromNow))
        ) {
          throw new Error("Not sent: this mailbox may no longer send from that address.");
        }

        await sendEmail({
          senderUserId: row.user_id as string,
          fromEmail: row.from_email as string,
          fromName: (row.from_name as string) || "",
          to,
          cc,
          bcc,
          subject: (row.subject as string) || "(No subject)",
          textBody: (row.text_body as string) || "",
          htmlBody: (row.html_body as string) || "",
          inReplyTo: (row.in_reply_to as string) || undefined,
          threadId: (row.thread_id as string) || undefined,
          attachments: attachments.length > 0 ? attachments : undefined,
        });

        for (const addr of [...to, ...cc, ...bcc]) {
          recordContactInteraction(row.user_id as string, addr);
        }

        db.prepare(
          "UPDATE scheduled_messages SET status = 'sent' WHERE id = ?"
        ).run(id);
        sentCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        db.prepare(
          "UPDATE scheduled_messages SET status = 'failed', error = ? WHERE id = ?"
        ).run(msg.slice(0, 500), id);
      }
    }
  } finally {
    processingLock = false;
  }

  return sentCount;
}

export function unsnoozeDueMessages(): number {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE messages
       SET folder = 'inbox', snoozed_until = '', is_read = 0
       WHERE folder = 'snoozed' AND snoozed_until != '' AND snoozed_until <= ?`
    )
    .run(nowIso);
  return Number(res.changes || 0);
}

const globalScheduler = globalThis as unknown as {
  __zinqSchedulerStarted?: boolean;
};

export function ensureBackgroundScheduler(): void {
  if (globalScheduler.__zinqSchedulerStarted) return;
  globalScheduler.__zinqSchedulerStarted = true;
  if (process.env.NODE_ENV === "test") return;

  const timer = setInterval(() => {
    void processDueScheduledMessages().catch((err) => {
      console.error("[Zinq Scheduler] Scheduled send error:", err);
    });
    try {
      unsnoozeDueMessages();
    } catch (err) {
      console.error("[Zinq Scheduler] Unsnooze error:", err);
    }
  }, 5000);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
}
