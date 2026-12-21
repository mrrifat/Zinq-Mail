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
  /** Password-protected email: its link token and the notice outside recipients get. */
  protectedToken?: string;
  protectedNotice?: { text: string; html: string };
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
      send_at, kind, status, protected_token, protected_text, protected_html
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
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
    input.kind,
    input.protectedToken || "",
    input.protectedNotice?.text || "",
    input.protectedNotice?.html || ""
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
    attachments: NonNullable<ScheduleInput["attachments"]>;
    protectedToken: string;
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
      "DELETE FROM scheduled_messages WHERE id = ? AND user_id = ? AND status = 'pending'"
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
      attachments: JSON.parse((row.attachments_json as string) || "[]") as NonNullable<ScheduleInput["attachments"]>,
      protectedToken: String(row.protected_token || ""),
    },
  };
}

let processingLock = false;
let lastPrune = 0;

/**
 * A queued send that could not go out (too big, storage full, blocked file,
 * policy): put it back in Drafts and tell the sender in their inbox, so the
 * email is never lost silently. The queued copy is then removed.
 */
async function returnFailedSendToDrafts(
  db: ReturnType<typeof getDb>,
  row: Record<string, unknown>,
  reason: string
): Promise<void> {
  const userId = row.user_id as string;
  const draftId = crypto.randomUUID();
  const text = (row.text_body as string) || "";
  db.prepare(
    `INSERT INTO messages (
      id, user_id, thread_id, folder, from_email, from_name,
      to_emails, cc_emails, bcc_emails, subject, snippet,
      text_body, html_body, is_read, is_starred, in_reply_to
    ) VALUES (?, ?, ?, 'drafts', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
  ).run(
    draftId,
    userId,
    (row.thread_id as string) || crypto.randomUUID(),
    (row.from_email as string) || "",
    (row.from_name as string) || "",
    (row.to_emails as string) || "[]",
    (row.cc_emails as string) || "[]",
    (row.bcc_emails as string) || "[]",
    (row.subject as string) || "(No subject)",
    text.trim().slice(0, 140),
    text,
    (row.html_body as string) || "",
    (row.in_reply_to as string) || ""
  );
  const to = JSON.parse((row.to_emails as string) || "[]") as string[];
  const { deliverBounceNotice } = await import("./bounce-notice");
  await deliverBounceNotice(db, {
    senderUserId: userId,
    fromEmail: (row.from_email as string) || "",
    recipient: to.join(", ") || "your recipients",
    subject: (row.subject as string) || "(No subject)",
    diagnostic: reason.slice(0, 500),
    local: "not_sent",
    dedupeKey: `scheduled:${row.id as string}`,
  });
  const { sealIfZk } = await import("../crypto/zk");
  await sealIfZk(db, userId, draftId);
  db.prepare("DELETE FROM scheduled_messages WHERE id = ?").run(row.id as string);
}

/** Removes old queued copies of mail that already went out (they held full text and attachments). */
function pruneFinishedQueues(db: ReturnType<typeof getDb>): void {
  if (Date.now() - lastPrune < 60 * 60 * 1000) return;
  lastPrune = Date.now();
  try {
    db.prepare("DELETE FROM scheduled_messages WHERE status IN ('sent', 'cancelled', 'failed')").run();
    db.prepare(
      `UPDATE outbound_queue SET text_body = '', html_body = ''
       WHERE status IN ('sent', 'failed') AND (text_body != '' OR html_body != '')`
    ).run();
  } catch (err) {
    console.warn("[Zinq Scheduler] prune skipped:", err);
  }
}

export async function processDueScheduledMessages(limit = 20): Promise<number> {
  if (processingLock) return 0;
  processingLock = true;
  let sentCount = 0;

  try {
    const db = getDb();
    pruneFinishedQueues(db);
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
          ...(row.protected_token
            ? {
                protectedNotice: {
                  text: String(row.protected_text || ""),
                  html: String(row.protected_html || ""),
                },
              }
            : {}),
        });

        for (const addr of [...to, ...cc, ...bcc]) {
          recordContactInteraction(row.user_id as string, addr);
        }

        // Sent: the queued copy (text and attachments) is no longer needed.
        db.prepare("DELETE FROM scheduled_messages WHERE id = ?").run(id);
        sentCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await returnFailedSendToDrafts(db, row, msg).catch((e) =>
          console.error("[Zinq Scheduler] could not save failed send as draft:", e)
        );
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
