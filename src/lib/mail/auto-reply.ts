/**
 * Automatic replies: when one is due, who may get it, and sending it to
 * people outside Zinq. Follows RFC 3834: never answer bulk or automatic mail,
 * spam, or a sender we can't confirm, and mark our own replies as automatic.
 */
import type { DatabaseSync } from "node:sqlite";
import { isBulkOrAutomated } from "../labels/auto-label";
import { isValidTimezone, utcToWall } from "../calendar/timezones";
import { getUserPreferences, type UserPreferences } from "../settings/preferences";
import { getSharedInboxSettings } from "./shared-inbox-settings";

export interface AutoReply {
  /** Whose reply this is: a person, or a shared inbox. Each sender gets one per 4 days. */
  ownerId: string;
  /** The mailbox it is sent through. */
  userId: string;
  fromEmail: string;
  fromName: string;
  subject: string;
  body: string;
  audience: UserPreferences["autoReplyAudience"];
  shared: boolean;
}

type Dates = Pick<UserPreferences, "autoReplyStart" | "autoReplyEnd" | "autoReplyTimezone" | "timezone">;

/** Today's date where the person is, from the start date up to and including the end date. */
export function autoReplyDue(prefs: Dates, now = Date.now()): boolean {
  const zone = [prefs.autoReplyTimezone, prefs.timezone].find((z) => z && isValidTimezone(z)) || "UTC";
  const today = new Date(utcToWall(now, zone)).toISOString().slice(0, 10);
  if (prefs.autoReplyStart && today < prefs.autoReplyStart) return false;
  return !prefs.autoReplyEnd || today <= prefs.autoReplyEnd;
}

export function personalAutoReply(
  db: DatabaseSync,
  user: { id: string; email: string; name: string; auto_reply_enabled: number; auto_reply_subject: string; auto_reply_body: string }
): AutoReply | undefined {
  if (user.auto_reply_enabled !== 1 || !user.auto_reply_body.trim()) return undefined;
  const prefs = getUserPreferences(db, user.id);
  if (!autoReplyDue(prefs)) return undefined;
  return {
    ownerId: user.id,
    userId: user.id,
    fromEmail: user.email,
    fromName: user.name,
    subject: user.auto_reply_subject.trim() || "Out of Office",
    body: user.auto_reply_body,
    audience: prefs.autoReplyAudience,
    shared: false,
  };
}

/** "Auto-acknowledge incoming mail" on a shared inbox. */
export function sharedAutoReply(db: DatabaseSync, aliasId: string, address: string, memberId: string): AutoReply | undefined {
  const s = getSharedInboxSettings(db, aliasId);
  if (!s.autoReplyEnabled || !s.autoReplyBody.trim()) return undefined;
  const org = db
    .prepare("SELECT o.name FROM aliases a JOIN organisations o ON o.id = a.org_id WHERE a.id = ?")
    .get(aliasId) as { name: string } | undefined;
  return {
    ownerId: aliasId,
    userId: memberId,
    fromEmail: address,
    fromName: org?.name || "",
    subject: s.autoReplySubject || "We received your message",
    body: s.autoReplyBody,
    audience: "everyone",
    shared: true,
  };
}

/** Whether this sender gets the reply now. Saying yes counts as their reply for the next 4 days. */
export function claimAutoReply(db: DatabaseSync, reply: AutoReply, senderEmail: string): boolean {
  const sender = senderEmail.trim().toLowerCase();
  if (!sender.includes("@") || sender === reply.fromEmail.toLowerCase()) return false;
  if (/no-?reply|do-?not-?reply|mailer-daemon|^postmaster@|^bounces?[@+-]/.test(sender)) return false;
  if (reply.audience === "domain" && sender.split("@")[1] !== reply.fromEmail.split("@")[1].toLowerCase()) return false;
  if (
    reply.audience === "contacts" &&
    !db.prepare("SELECT 1 FROM contacts WHERE user_id = ? AND LOWER(email) = ?").get(reply.userId, sender)
  ) {
    return false;
  }
  const recent = db
    .prepare(
      `SELECT replied_at FROM auto_reply_log
       WHERE user_id = ? AND sender_email = ?
         AND datetime(replied_at, '+4 days') > datetime('now')`
    )
    .get(reply.ownerId, sender);
  if (recent) return false;
  db.prepare(
    `INSERT INTO auto_reply_log (user_id, sender_email, replied_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id, sender_email) DO UPDATE SET replied_at = datetime('now')`
  ).run(reply.ownerId, sender);
  return true;
}

export function autoReplyHtml(body: string): string {
  const safe = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<p>${safe.replace(/\r?\n/g, "<br/>")}</p>`;
}

export interface IncomingMail {
  fromEmail: string;
  /** Who the sending server said it was from; empty for bounces. */
  envelopeFrom: string;
  recipient: string;
  /** To and Cc addresses. */
  addressedTo: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  messageIdHeader: string;
  references: string;
  folder: string;
  auth: { spf: string; dmarc: string };
  headers: { listId?: string; listUnsubscribe?: string; precedence?: string; autoSubmitted?: string; suppress?: string };
}

/** False for anything that isn't a real person writing straight to this address. */
export function deservesAutoReply(mail: IncomingMail): boolean {
  if (!mail.envelopeFrom || mail.folder === "spam" || mail.folder === "trash") return false;
  if (!mail.addressedTo.some((a) => a.toLowerCase() === mail.recipient.toLowerCase())) return false;
  // A forged sender would turn our reply into spam for someone else.
  const sameDomain = mail.envelopeFrom.split("@")[1] === mail.fromEmail.split("@")[1];
  if (mail.auth.dmarc !== "pass" && !(mail.auth.dmarc !== "fail" && mail.auth.spf === "pass" && sameDomain)) return false;
  if (/\b(all|oof|autoreply)\b/i.test(mail.headers.suppress || "")) return false;
  return !isBulkOrAutomated({
    userId: "",
    direction: "inbound",
    fromEmail: mail.fromEmail,
    toEmails: mail.addressedTo,
    subject: mail.subject,
    textBody: mail.textBody,
    htmlBody: mail.htmlBody,
    ...mail.headers,
  });
}

/** Answers mail that came in from outside. Never throws: the mail itself is already delivered. */
export async function answerIncoming(db: DatabaseSync, reply: AutoReply, mail: IncomingMail): Promise<boolean> {
  try {
    if (!deservesAutoReply(mail) || !claimAutoReply(db, reply, mail.fromEmail)) return false;
    const { sendEmail } = await import("./sender");
    const { outcomes } = await sendEmail({
      senderUserId: reply.userId,
      fromEmail: reply.fromEmail,
      fromName: reply.fromName,
      to: [mail.fromEmail],
      subject: reply.subject,
      textBody: reply.body,
      htmlBody: autoReplyHtml(reply.body),
      inReplyTo: mail.messageIdHeader,
      references: `${mail.references} ${mail.messageIdHeader}`.trim(),
      ...(reply.shared ? { replyTo: "" } : {}),
      automatic: true,
    });
    const failed = outcomes.find((o) => o.status === "failed");
    if (failed) console.warn(`[Zinq Auto-reply] not sent for ${reply.fromEmail}: ${failed.detail}`);
    return !failed;
  } catch (err) {
    console.warn("[Zinq Auto-reply] not sent:", err);
    return false;
  }
}
