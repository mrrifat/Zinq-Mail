import type { DatabaseSync } from "node:sqlite";
import { addSuppression } from "./suppression";
import { findForward } from "./forwarding";
import { deliverBounceNotice, explainBounce } from "./bounce-notice";
import { recordMailEvent } from "../superadmin/sending-health";
import { checkAfterMailEvent } from "./sender-protection";

/** The parts of a Mailgun webhook "event-data" we use. */
export interface MailgunEventData {
  id?: string;
  event?: string;
  severity?: string;
  reason?: string;
  recipient?: string;
  timestamp?: number;
  envelope?: { sender?: string; targets?: string };
  message?: { headers?: { from?: string; subject?: string; "message-id"?: string } };
  "delivery-status"?: {
    code?: number;
    message?: string;
    description?: string;
    "enhanced-code"?: string | null;
    "attempt-no"?: number;
    "mx-host"?: string;
    "bounce-type"?: string;
  };
}

/** A delayed message gets one "still trying" notice once it is this old. */
export const DELAY_WARNING_MS = 4 * 60 * 60 * 1000;

function addressOf(s: string): string {
  const m = (s || "").match(/<([^>]+)>/);
  return (m ? m[1] : s || "").trim().toLowerCase();
}

/**
 * Find the Zinq user who sent the message, from its Message-ID (our own
 * Sent copy), falling back to the sender address.
 */
function findSender(
  db: DatabaseSync,
  messageId: string,
  senderAddress: string
): { userId: string; fromEmail: string; subject: string; createdAt: string } | null {
  const bare = messageId.replace(/^<|>$/g, "").trim();
  if (bare) {
    const row = db
      .prepare(
        `SELECT user_id, from_email, subject, created_at FROM messages
         WHERE folder = 'sent' AND (message_id_header = ? OR message_id_header = ?)
         ORDER BY created_at ASC LIMIT 1`
      )
      .get(`<${bare}>`, bare) as
      | { user_id: string; from_email: string; subject: string; created_at: string }
      | undefined;
    if (row) {
      return { userId: row.user_id, fromEmail: row.from_email, subject: row.subject, createdAt: row.created_at };
    }
  }
  if (!senderAddress) return null;
  const user = db
    .prepare("SELECT id FROM users WHERE lower(email) = ?")
    .get(senderAddress) as { id: string } | undefined;
  return user ? { userId: user.id, fromEmail: senderAddress, subject: "", createdAt: "" } : null;
}

/** Pause the sender automatically when bounces or complaints cross the line. */
async function protect(db: DatabaseSync, senderEmail: string, senderDomain: string, now: Date) {
  try {
    await checkAfterMailEvent(db, { senderEmail, senderDomain }, now);
  } catch (err) {
    console.error("[Mailgun webhook] sender check failed:", err);
  }
}

function parseCreatedAt(s: string): number {
  if (!s) return 0;
  const t = Date.parse(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Handle one Mailgun event:
 * - failed/permanent: bounce notice to the sender; hard bounces (address
 *   doesn't exist) go on the sending domain's do-not-send list.
 * - failed/temporary: Mailgun keeps retrying; once the message is 4 hours
 *   old the sender gets a single "delivery delayed" notice.
 * - complained: the address goes on the sending domain's do-not-send list.
 */
export async function handleMailgunEvent(
  db: DatabaseSync,
  evt: MailgunEventData,
  now = new Date()
): Promise<void> {
  const eventType = (evt.event || "").toLowerCase();
  const recipient = (evt.recipient || "").trim().toLowerCase();
  if (!recipient) return;

  const senderAddress = addressOf(evt.envelope?.sender || evt.message?.headers?.from || "");
  const headerFrom = addressOf(evt.message?.headers?.from || "");
  const senderDomain = (headerFrom || senderAddress).split("@")[1] || "";
  const messageId = evt.message?.headers?.["message-id"] || "";
  const ds = evt["delivery-status"] || {};
  const diagnostic = (ds.message || ds.description || "").trim();
  const enhanced = ds["enhanced-code"] || "";
  const smtpCode = Number(ds.code || 0) || undefined;

  const forward = findForward(db, messageId, recipient);

  if (eventType === "complained") {
    addSuppression(db, recipient, "complaint", senderDomain, "Marked your mail as spam");
    recordMailEvent(db, "complained", recipient, senderDomain, now, headerFrom || senderAddress, {
      detail: "Marked as spam",
    });
    // Someone marking forwarded mail as spam says nothing about what this organisation writes.
    if (!forward) await protect(db, headerFrom || senderAddress, senderDomain, now);
    return;
  }

  if (eventType !== "failed") return;
  const reason = (evt.reason || "").toLowerCase();
  const sender = forward
    ? {
        userId: forward.user_id,
        fromEmail: forward.via_address,
        subject: forward.subject,
        createdAt: forward.created_at,
      }
    : findSender(db, messageId, headerFrom || senderAddress);
  const forwarded = forward ? { from: forward.original_from } : undefined;

  if (evt.severity === "temporary") {
    if (!sender) return;
    const age = now.getTime() - parseCreatedAt(sender.createdAt);
    if (!sender.createdAt || age < DELAY_WARNING_MS) return;
    await deliverBounceNotice(db, {
      senderUserId: sender.userId,
      fromEmail: sender.fromEmail,
      recipient,
      subject: sender.subject || evt.message?.headers?.subject || "(No subject)",
      originalMessageId: messageId,
      smtpCode,
      enhanced,
      diagnostic,
      remoteMta: ds["mx-host"],
      attempts: ds["attempt-no"],
      local: "delayed",
      forwarded,
      dedupeKey: `delay:${messageId || evt.id}:${recipient}`,
      now,
    });
    return;
  }

  if (evt.severity !== "permanent") return;

  // Mailgun refused to send because the address is already on its list:
  // the earlier bounce was already reported, say so plainly.
  const suppressedByMailgun = reason.startsWith("suppress-");
  const ex = explainBounce({ smtpCode, enhanced, message: diagnostic, recipient });
  const hard =
    reason === "suppress-bounce" ||
    (reason === "bounce" && (ds["bounce-type"] === "hard" || ex.hard));

  if (hard) {
    addSuppression(db, recipient, "bounce", senderDomain, `${smtpCode || ""} ${diagnostic}`.trim());
  } else if (reason === "suppress-complaint") {
    addSuppression(db, recipient, "complaint", senderDomain, "Marked your mail as spam");
  }
  // Mailgun refusing an address that is already on its list never reached
  // anyone: it doesn't count against the sender's bounce rate. Neither does
  // a forwarded email the destination refused.
  if (!suppressedByMailgun && !forward) {
    recordMailEvent(db, "bounced", recipient, senderDomain, now, headerFrom || senderAddress, {
      detail: [smtpCode, enhanced, diagnostic].filter(Boolean).join(" ") || reason,
      hard,
    });
    await protect(db, headerFrom || senderAddress, senderDomain, now);
  }

  if (!sender) return;
  await deliverBounceNotice(db, {
    senderUserId: sender.userId,
    fromEmail: sender.fromEmail,
    recipient,
    subject: sender.subject || evt.message?.headers?.subject || "(No subject)",
    originalMessageId: messageId,
    smtpCode,
    enhanced,
    diagnostic: suppressedByMailgun ? "" : diagnostic,
    remoteMta: ds["mx-host"],
    attempts: ds["attempt-no"],
    local: suppressedByMailgun ? "suppressed" : reason === "old" ? "expired" : undefined,
    forwarded,
    dedupeKey: `fail:${messageId || evt.id}:${recipient}`,
    now,
  });
}
