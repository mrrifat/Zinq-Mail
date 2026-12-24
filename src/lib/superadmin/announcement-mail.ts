/**
 * System mail: puts a platform announcement straight into people's own
 * inboxes as a branded message from team@ (so it lands in the Primary tab, not Updates), with no outside delivery
 * (so it costs no sending reputation and can't bounce). Each person gets
 * an announcement at most once.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { allocateImapUid, notifyMailboxChange } from "../mail/imap-store";
import { renderSystemEmail, webmailUrl } from "../mail/system-email";
import { getEmailTranslator, getUserEmailLocale, resolveEmailLocale } from "../mail/email-i18n";
import type { Locale } from "../../i18n/locales";
import type { Announcement } from "./announcements";

export type AnnouncementAudience = "everyone" | "admins";

export function updatesAddress(): string {
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim();
  return `team@${domain}`;
}

export function announcementSubject(a: Pick<Announcement, "level" | "message">, locale?: Locale): string {
  const t = getEmailTranslator(resolveEmailLocale(locale));
  const prefix =
    a.level === "incident"
      ? t("announcement.prefixIncident")
      : a.level === "maintenance"
        ? t("announcement.prefixMaintenance")
        : t("announcement.prefixInfo");
  const first = a.message.split(/(?<=[.!?])\s/)[0].slice(0, 90);
  return `${prefix}: ${first}`;
}

/** Active mailboxes that should get it: everyone, or only owners and admins; one organisation when the notice is for one. */
export function announcementRecipients(db: DatabaseSync, a: Pick<Announcement, "org_id">, audience: AnnouncementAudience) {
  const where = ["status = 'active'"];
  const args: string[] = [];
  if (a.org_id) {
    where.push("org_id = ?");
    args.push(a.org_id);
  }
  if (audience === "admins") where.push("role IN ('owner', 'admin')");
  return db.prepare(`SELECT id, email FROM users WHERE ${where.join(" AND ")} ORDER BY email`).all(...args) as unknown as Array<{
    id: string;
    email: string;
  }>;
}

/** Delivers to one batch of people; returns how many new messages were made. */
export function deliverAnnouncementMail(
  db: DatabaseSync,
  a: Pick<Announcement, "id" | "level" | "message">,
  recipients: Array<{ id: string; email: string }>
): number {
  const from = updatesAddress();
  let made = 0;
  for (const r of recipients) {
    const header = `<announcement-${a.id}.${r.id}@zinq-updates>`;
    if (db.prepare("SELECT 1 FROM messages WHERE user_id = ? AND message_id_header = ?").get(r.id, header)) continue;
    const locale = getUserEmailLocale(db, r.id);
    const t = getEmailTranslator(locale);
    const subject = announcementSubject(a, locale);
    const { text, html } = renderSystemEmail({
      locale,
      to: "",
      subject,
      heading: subject.slice(0, subject.indexOf(": ")),
      paragraphs: [a.message],
      action: a.level === "info" ? undefined : { label: t("announcement.actionStatus"), url: `${webmailUrl()}/status` },
      sentBecause: t("announcement.sentBecause"),
    });
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO messages (
        id, user_id, thread_id, folder, from_email, from_name, to_emails,
        subject, snippet, text_body, html_body, is_read, imap_uid, message_id_header,
        auth_spf, auth_dkim, auth_dmarc
      ) VALUES (?, ?, ?, 'inbox', ?, 'Zinq Mail', ?, ?, ?, ?, ?, 0, ?, ?, 'pass', 'pass', 'pass')`
    ).run(id, r.id, id, from, JSON.stringify([r.email]), subject, a.message.slice(0, 140), text, html, allocateImapUid(db, r.id, "inbox"), header);
    notifyMailboxChange(r.id, "inbox");
    made += 1;
  }
  return made;
}

/** Sends in small batches so a large platform doesn't hold up other requests. */
export async function sendAnnouncementMail(db: DatabaseSync, a: Announcement, audience: AnnouncementAudience): Promise<number> {
  const all = announcementRecipients(db, a, audience);
  let made = 0;
  for (let i = 0; i < all.length; i += 100) {
    made += deliverAnnouncementMail(db, a, all.slice(i, i + 100));
    await new Promise((resolve) => setImmediate(resolve));
  }
  return made;
}
