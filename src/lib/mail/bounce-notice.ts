import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { allocateImapUid, notifyMailboxChange } from "./imap-store";
import { addStorageUsage } from "./routing";
import { getBlobStorage, normalizeDataRegion } from "../storage/blob";

/**
 * Bounce notices ("Mail Delivery System" messages) put in the sender's own
 * inbox when an email could not be delivered, or is delayed.
 *
 * Each notice is a standard RFC 3464 delivery status notification
 * (multipart/report with a machine-readable message/delivery-status part and
 * the original headers), so mail apps over IMAP recognise it, plus a short
 * plain-language explanation that the webmail shows.
 */

export type BounceKind =
  | "no_such_user"
  | "no_such_domain"
  | "mailbox_full"
  | "mailbox_disabled"
  | "too_large"
  | "rejected_spam"
  | "rejected_policy"
  | "suppressed"
  | "sending_blocked"
  | "expired"
  | "delayed"
  | "other";

export interface BounceExplanation {
  kind: BounceKind;
  /** Short heading, e.g. "Address not found". */
  title: string;
  /** One or two plain sentences on what happened. */
  explanation: string;
  /** What the sender can do about it. */
  advice: string;
  /** Hard bounces are permanent facts about the address (it doesn't exist). */
  hard: boolean;
  /** RFC 3463 status, e.g. 5.1.1. */
  status: string;
}

function pickEnhanced(text: string): string {
  const m = text.match(/\b([245])\.(\d{1,3})\.(\d{1,3})\b/);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : "";
}

/**
 * Turn an SMTP reply (code, enhanced code, text) into a plain explanation.
 * Works for replies from remote servers, Mailgun events and our own checks.
 */
export function explainBounce(input: {
  smtpCode?: number;
  enhanced?: string;
  message?: string;
  recipient: string;
  /** Our own reason when no remote server was involved. */
  local?: "suppressed" | "sending_blocked" | "not_sent" | "expired" | "delayed";
}): BounceExplanation {
  const msg = (input.message || "").toLowerCase();
  const enhanced = input.enhanced || pickEnhanced(input.message || "");
  const code = input.smtpCode || 0;
  const domain = input.recipient.split("@")[1] || "the recipient's domain";
  const temp = code >= 400 && code < 500;
  const status = enhanced || (code >= 500 ? "5.0.0" : code >= 400 ? "4.0.0" : "5.0.0");

  const make = (
    kind: BounceKind,
    title: string,
    explanation: string,
    advice: string,
    hard = false,
    st = status
  ): BounceExplanation => ({ kind, title, explanation, advice, hard, status: st });

  if (input.local === "delayed") {
    return make(
      "delayed",
      "Delivery delayed",
      `Your message to ${input.recipient} hasn't been delivered yet because the receiving server isn't accepting it right now.`,
      "You don't need to do anything. We'll keep trying for up to 5 days and let you know if it can't be delivered.",
      false,
      enhanced || "4.0.0"
    );
  }
  if (input.local === "suppressed") {
    return make(
      "suppressed",
      "Not sent to this address",
      `We didn't send your message to ${input.recipient} because earlier mail to this address bounced as non-existent, or the recipient marked mail from your domain as spam.`,
      "Check the address for typos. If you're sure it works now, an admin can remove it from the blocked list in Admin > Deliverability, then send again.",
      false,
      "5.7.1"
    );
  }
  if (input.local === "not_sent") {
    return make(
      "sending_blocked",
      "Message not sent",
      `Your message to ${input.recipient} wasn't sent: ${input.message || "something went wrong"}.`,
      "We put it back in your Drafts folder. Fix the problem described above (add any attachments again if needed), then send it again.",
      false,
      "5.7.1"
    );
  }
  if (input.local === "sending_blocked") {
    return make(
      "sending_blocked",
      "Message not sent",
      `Your message to ${input.recipient} wasn't sent: ${input.message || "sending is paused for this account"}.`,
      "Fix the problem described above, then send the message again from your Sent folder.",
      false,
      "5.7.1"
    );
  }
  if (input.local === "expired") {
    return make(
      "expired",
      "Gave up after several days",
      `We tried to deliver your message to ${input.recipient} for several days, but the receiving server kept turning it away temporarily.`,
      "The recipient's mail server may be down or misconfigured. Try again later, or reach the person another way.",
      false,
      enhanced && enhanced.startsWith("5") ? enhanced : "4.4.7"
    );
  }

  const has = (...words: string[]) => words.some((w) => msg.includes(w));

  if (
    enhanced === "5.1.1" || enhanced === "5.1.0" || enhanced === "5.1.6" || enhanced === "5.1.3" ||
    (code === 550 && has("does not exist", "doesn't exist", "no such user", "user unknown", "unknown user", "recipient not found", "address rejected", "invalid recipient", "mailbox unavailable", "no mailbox", "not found"))
  ) {
    return make(
      "no_such_user",
      "Address not found",
      `Your message wasn't delivered to ${input.recipient} because the address couldn't be found, or is unable to receive mail.`,
      "Check the address for typos or extra spaces, then try again.",
      true,
      enhanced || "5.1.1"
    );
  }
  if (enhanced === "5.1.2" || enhanced === "5.4.4" || has("no mx", "domain not found", "host not found", "enotfound", "name or service not known", "nxdomain")) {
    return make(
      "no_such_domain",
      "Domain not found",
      `Your message wasn't delivered because ${domain} couldn't be found or doesn't accept email.`,
      "Check the part of the address after the @ for typos.",
      true,
      enhanced || "5.1.2"
    );
  }
  if (enhanced === "4.2.2" || enhanced === "5.2.2" || has("quota", "mailbox full", "mailbox is full", "over quota", "insufficient storage", "out of storage")) {
    return make(
      "mailbox_full",
      "Recipient's mailbox is full",
      `Your message to ${input.recipient} couldn't be delivered because their mailbox is out of space.`,
      "Let them know another way, or try again in a day or two once they've made room.",
      false,
      enhanced || (temp ? "4.2.2" : "5.2.2")
    );
  }
  if (enhanced === "5.2.1" || enhanced === "5.2.0" || has("disabled", "inactive", "suspended", "account closed", "deactivated")) {
    return make(
      "mailbox_disabled",
      "Mailbox disabled",
      `Your message wasn't delivered to ${input.recipient} because the mailbox is disabled or no longer in use.`,
      "Reach the person another way and ask for a current email address.",
      false,
      enhanced || "5.2.1"
    );
  }
  if (enhanced === "5.3.4" || enhanced === "5.2.3" || code === 552 && has("size", "too large", "too big") || has("message too large", "message size exceeds", "size limit")) {
    return make(
      "too_large",
      "Message too large",
      `Your message to ${input.recipient} was larger than their mail server accepts.`,
      "Remove or shrink large attachments, or share them with a link, then send again.",
      false,
      enhanced || "5.3.4"
    );
  }
  if (has("spam", "blocklist", "blacklist", "block list", "spamhaus", "reputation", "rbl", "junk", "content rejected", "bulk mail")) {
    return make(
      "rejected_spam",
      "Rejected as possible spam",
      `The receiving server for ${domain} turned your message away because it looked like spam to them.`,
      "Try a plain message without lots of links or large images. If it keeps happening, contact Zinq support with this notice.",
      false,
      enhanced || "5.7.1"
    );
  }
  if (enhanced.startsWith("5.7") || enhanced.startsWith("4.7") || has("not permitted", "not allowed", "policy", "dmarc", "spf", "unauthenticated", "access denied", "relay")) {
    return make(
      "rejected_policy",
      "Blocked by the recipient's server",
      `The receiving server for ${domain} refused your message because of a rule on their side.`,
      "The recipient may only accept mail from certain senders. Ask them to allow your address, or reach them another way.",
      false,
      enhanced || "5.7.1"
    );
  }
  return make(
    "other",
    temp ? "Delivery problem" : "Message not delivered",
    `Your message couldn't be delivered to ${input.recipient}. The receiving server gave the reason below.`,
    "Check the address and try again later. If it keeps failing, contact Zinq support with this notice.",
    false
  );
}

export interface BounceNoticeInput {
  senderUserId: string;
  /** The address the original message was sent from. */
  fromEmail: string;
  recipient: string;
  subject: string;
  /** Message-ID of the original message, with or without angle brackets. */
  originalMessageId?: string;
  smtpCode?: number;
  enhanced?: string;
  /** The receiving server's reply, shown under Technical details. */
  diagnostic?: string;
  remoteMta?: string;
  attempts?: number;
  local?: "suppressed" | "sending_blocked" | "not_sent" | "expired" | "delayed";
  /** The message was forwarded by fromEmail, not written there. */
  forwarded?: { from: string };
  /** Dedupe key: a notice with the same key is written once. */
  dedupeKey?: string;
  now?: Date;
}

const noticeTableReady = new WeakSet<DatabaseSync>();
function ensureNoticeTable(db: DatabaseSync) {
  if (noticeTableReady.has(db)) return;
  db.exec(
    `CREATE TABLE IF NOT EXISTS bounce_notices (
      dedupe_key TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`
  );
  noticeTableReady.add(db);
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function angle(id: string): string {
  const t = id.trim();
  if (!t) return "";
  return t.startsWith("<") ? t : `<${t}>`;
}

function headerSafe(s: string): string {
  return s.replace(/[\r\n]+/g, " ").trim();
}

/** RFC 2047 encode a header value when it isn't plain ASCII. */
function encodeHeader(s: string): string {
  const clean = headerSafe(s);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

export function buildBounceBodies(
  input: BounceNoticeInput,
  ex: BounceExplanation
): { text: string; html: string; subject: string } {
  const failed = ex.kind !== "delayed";
  const subject = `${failed ? "Delivery failed" : "Delivery delayed"}: ${input.subject || "(No subject)"}`;
  const reply = (input.diagnostic || "").trim();
  const codeLine = [input.smtpCode ? String(input.smtpCode) : "", ex.status].filter(Boolean).join(" ");

  const textLines = [
    ex.title,
    "",
    ex.explanation,
    "",
    ex.advice,
    "",
    "Technical details",
    `Recipient: ${input.recipient}`,
    `Status: ${codeLine}`,
  ];
  if (input.remoteMta) textLines.push(`Receiving server: ${input.remoteMta}`);
  if (reply) textLines.push(`Server reply: ${reply}`);
  if (input.attempts && input.attempts > 1) textLines.push(`Attempts: ${input.attempts}`);
  textLines.push(`Original subject: ${input.subject || "(No subject)"}`);
  const text = textLines.join("\n");

  const row = (label: string, value: string, mono = false) =>
    `<tr><td style="padding:3px 16px 3px 0;color:#6B7280;white-space:nowrap;vertical-align:top">${esc(label)}</td>` +
    `<td style="padding:3px 0;color:#111827;word-break:break-word;${mono ? "font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;" : ""}">${esc(value)}</td></tr>`;

  const details = [
    row("Recipient", input.recipient),
    row("Status", codeLine),
    input.remoteMta ? row("Receiving server", input.remoteMta) : "",
    reply ? row("Server reply", reply, true) : "",
    input.attempts && input.attempts > 1 ? row("Attempts", String(input.attempts)) : "",
    row("Original subject", input.subject || "(No subject)"),
  ].join("");

  // Calm, quiet layout: an icon-free heading, two short paragraphs and a
  // muted details box. Inline styles only, since mail clients strip <style>.
  const html = `<div style="font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.55;color:#111827;max-width:560px">
<p style="margin:0 0 4px;font-size:12px;color:#6B7280">${failed ? "Message not delivered" : "Still trying"}</p>
<h2 style="margin:0 0 12px;font-size:18px;line-height:1.35;font-weight:600;color:#111827">${esc(ex.title)}</h2>
<p style="margin:0 0 10px">${esc(ex.explanation)}</p>
<p style="margin:0 0 20px;color:#374151">${esc(ex.advice)}</p>
<div style="border:1px solid #E5E7EB;border-radius:8px;padding:12px 14px;background:#F9FAFB">
<p style="margin:0 0 6px;font-size:12px;font-weight:600;color:#374151">Technical details</p>
<table role="presentation" style="border-collapse:collapse;font-size:13px;line-height:1.5">${details}</table>
</div>
</div>`;

  return { text, html, subject };
}

function buildRawDsn(
  input: BounceNoticeInput,
  ex: BounceExplanation,
  bodies: { text: string; html: string; subject: string },
  ids: { messageId: string; date: Date; reportingMta: string; originalDate?: string }
): Buffer {
  const outer = `zinq-report-${crypto.randomUUID()}`;
  const alt = `zinq-alt-${crypto.randomUUID()}`;
  const senderDomain = input.fromEmail.split("@")[1] || "localhost";
  const failed = ex.kind !== "delayed";
  const orig = angle(input.originalMessageId || "");
  const b64 = (s: string) =>
    Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");

  const dsnFields = [
    `Reporting-MTA: dns; ${ids.reportingMta}`,
    `Arrival-Date: ${(ids.originalDate ? new Date(ids.originalDate) : ids.date).toUTCString()}`,
    "",
    `Final-Recipient: rfc822; ${headerSafe(input.recipient)}`,
    `Action: ${failed ? "failed" : "delayed"}`,
    `Status: ${ex.status}`,
    ...(input.remoteMta ? [`Remote-MTA: dns; ${headerSafe(input.remoteMta)}`] : []),
    ...(input.diagnostic
      ? [`Diagnostic-Code: smtp; ${headerSafe([input.smtpCode || "", input.diagnostic].filter(Boolean).join(" ")).slice(0, 900)}`]
      : []),
    `Last-Attempt-Date: ${ids.date.toUTCString()}`,
    ...(failed ? [] : [`Will-Retry-Until: ${new Date(ids.date.getTime() + 5 * 86400_000).toUTCString()}`]),
  ];

  const originalHeaders = [
    `From: ${headerSafe(input.fromEmail)}`,
    `To: ${headerSafe(input.recipient)}`,
    `Subject: ${encodeHeader(input.subject || "(No subject)")}`,
    ...(orig ? [`Message-ID: ${orig}`] : []),
  ];

  const lines = [
    `From: Mail Delivery System <mailer-daemon@${senderDomain}>`,
    `To: ${headerSafe(input.fromEmail)}`,
    `Subject: ${encodeHeader(bodies.subject)}`,
    `Date: ${ids.date.toUTCString()}`,
    `Message-ID: ${ids.messageId}`,
    ...(orig ? [`In-Reply-To: ${orig}`, `References: ${orig}`] : []),
    "Auto-Submitted: auto-replied",
    "MIME-Version: 1.0",
    `Content-Type: multipart/report; report-type=delivery-status; boundary="${outer}"`,
    "",
    "This is a delivery status notification in MIME format.",
    "",
    `--${outer}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(bodies.text),
    `--${alt}`,
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(bodies.html),
    `--${alt}--`,
    "",
    `--${outer}`,
    "Content-Type: message/delivery-status",
    "",
    ...dsnFields,
    "",
    `--${outer}`,
    "Content-Type: text/rfc822-headers",
    "",
    ...originalHeaders,
    "",
    `--${outer}--`,
    "",
  ];
  return Buffer.from(lines.join("\r\n"), "utf8");
}

/**
 * Put a bounce or delay notice in the sender's inbox, threaded with the
 * original message. Returns the new message id, or null when it was a
 * duplicate or the sender is not a local mailbox.
 */
export async function deliverBounceNotice(
  db: DatabaseSync,
  input: BounceNoticeInput
): Promise<string | null> {
  ensureNoticeTable(db);
  const now = input.now || new Date();
  const ex = explainBounce({
    smtpCode: input.smtpCode,
    enhanced: input.enhanced,
    message: input.diagnostic,
    recipient: input.recipient,
    local: input.local,
  });
  if (input.forwarded) {
    const what = input.forwarded.from ? `An email from ${input.forwarded.from}` : "New email";
    if (ex.kind === "delayed") {
      ex.explanation = `${what} to ${input.fromEmail} hasn't been forwarded to ${input.recipient} yet because the receiving server isn't accepting it right now.`;
    } else if (input.local === "suppressed") {
      ex.title = "Forwarding stopped for this address";
      ex.explanation = `${input.fromEmail} no longer forwards to ${input.recipient}, because earlier mail to that address bounced as non-existent or was marked as spam there.`;
      ex.advice =
        "Change the forwarding address. If you're sure it works now, an admin can remove it from the blocked list in Admin > Deliverability.";
    } else {
      ex.explanation = `${what} to ${input.fromEmail} couldn't be forwarded to ${input.recipient}.`;
      ex.advice = "Check that the forwarding address is right and still accepts mail. The sender was not told, so contact them if you need the email again.";
    }
  }

  const user = db
    .prepare(
      `SELECT u.id, u.email, o.data_region FROM users u
       LEFT JOIN organisations o ON o.id = u.org_id WHERE u.id = ?`
    )
    .get(input.senderUserId) as { id: string; email: string; data_region?: string | null } | undefined;
  if (!user) return null;

  const id = crypto.randomUUID();
  if (input.dedupeKey) {
    const claimed = db
      .prepare(
        "INSERT OR IGNORE INTO bounce_notices (dedupe_key, message_id, created_at) VALUES (?, ?, ?)"
      )
      .run(input.dedupeKey, id, now.toISOString());
    if (!claimed.changes) return null;
  }

  // Thread the notice with the original sent message when we can find it.
  const orig = angle(input.originalMessageId || "");
  const bare = orig.replace(/^<|>$/g, "");
  const original = orig
    ? (db
        .prepare(
          `SELECT thread_id, created_at FROM messages
           WHERE user_id = ? AND (message_id_header = ? OR message_id_header = ?)
           ORDER BY created_at ASC LIMIT 1`
        )
        .get(user.id, orig, bare) as { thread_id: string; created_at: string } | undefined)
    : undefined;
  const threadId = original?.thread_id || crypto.randomUUID();

  const senderDomain = input.fromEmail.split("@")[1] || "zinq.local";
  const messageIdHeader = `<bounce-${id}@${senderDomain}>`;
  const reportingMta =
    process.env.ZINQ_MAIL_HOSTNAME || `mail.${process.env.ZINQ_DEFAULT_DOMAIN || senderDomain}`;
  const bodies = buildBounceBodies(input, ex);
  const raw = buildRawDsn(input, ex, bodies, {
    messageId: messageIdHeader,
    date: now,
    reportingMta,
    originalDate: original?.created_at,
  });

  let rawKey = "";
  try {
    rawKey = `raw/${id}.eml`;
    const blob = user.data_region ? getBlobStorage(normalizeDataRegion(user.data_region)) : getBlobStorage();
    await blob.put(rawKey, raw, "message/rfc822");
  } catch (err) {
    console.warn("[Zinq Bounce] could not store raw notice, IMAP will show a rebuilt copy:", err);
    rawKey = "";
  }

  const uid = allocateImapUid(db, user.id, "inbox");
  db.prepare(
    `INSERT INTO messages (
      id, user_id, thread_id, folder, from_email, from_name,
      to_emails, cc_emails, bcc_emails, subject, snippet,
      text_body, html_body, is_read, is_starred, imap_uid,
      message_id_header, in_reply_to, raw_storage_key
    ) VALUES (?, ?, ?, 'inbox', ?, 'Mail Delivery System', ?, '[]', '[]', ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
  ).run(
    id,
    user.id,
    threadId,
    `mailer-daemon@${senderDomain}`,
    JSON.stringify([input.fromEmail]),
    bodies.subject,
    `${ex.title}. ${ex.explanation}`.slice(0, 140),
    bodies.text,
    bodies.html,
    uid,
    messageIdHeader,
    orig,
    rawKey
  );
  addStorageUsage(db, user.id, raw.length);
  notifyMailboxChange(user.id, "inbox");
  return id;
}
