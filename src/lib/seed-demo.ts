import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { renderSystemEmail, webmailUrl } from "./mail/system-email";
import { getEmailTranslator, getUserEmailLocale } from "./mail/email-i18n";

/**
 * Put a branded welcome directly into a new mailbox. This works even before
 * the organisation's DNS can receive outside mail. Existing invites and admin
 * creation use the same path; calling it again never duplicates the messages.
 */
export function seedWelcomeMessages(
  db: DatabaseSync,
  userId: string,
  userEmail: string,
  userName: string,
  domainName: string,
  role = "member"
) {
  // Only people who can change DNS get the domain setup steps.
  const canManageDomains = role === "owner" || role === "admin";
  const existing = db
    .prepare("SELECT COUNT(*) as count FROM messages WHERE user_id = ?")
    .get(userId) as { count: number };

  if (existing.count > 0) return;

  const locale = getUserEmailLocale(db, userId);
  const t = getEmailTranslator(locale);
  const welcomeSubject = t("welcome.subject");
  const domainSubject = t("welcome.domainSubject", { domain: domainName });
  const welcome = renderSystemEmail({
    locale,
    to: userEmail,
    subject: welcomeSubject,
    paragraphs: [
      t("welcome.greeting", { name: userName }),
      t("welcome.body"),
      canManageDomains ? t("welcome.nextAdmin") : t("welcome.nextMember"),
    ],
    facts: [[t("welcome.factMailbox"), userEmail]],
    action: {
      label: canManageDomains ? t("welcome.actionAdmin") : t("welcome.actionMember"),
      url: canManageDomains ? `${webmailUrl()}/admin` : webmailUrl(),
    },
    sentBecause: t("welcome.sentBecause"),
  });

  const domainSetup = renderSystemEmail({
    locale,
    to: userEmail,
    subject: domainSubject,
    paragraphs: [
      t("welcome.domainBody", { domain: domainName }),
      t("welcome.domainNext"),
    ],
    action: { label: t("welcome.domainAction"), url: `${webmailUrl()}/admin` },
    sentBecause: t("welcome.domainSentBecause", { domain: domainName }),
  });

  const allSamples = [
    {
      fromEmail: "hello@zinqmail.com",
      fromName: "Zinq Mail",
      subject: welcomeSubject,
      textBody: welcome.text,
      htmlBody: welcome.html,
      isRead: 0,
      isStarred: 1,
      minutesAgo: 2,
    },
    {
      fromEmail: "hello@zinqmail.com",
      fromName: "Zinq Mail",
      subject: domainSubject,
      textBody: domainSetup.text,
      htmlBody: domainSetup.html,
      isRead: 0,
      isStarred: 0,
      minutesAgo: 1,
      adminOnly: true,
    },
  ];
  const samples = allSamples.filter((m) => canManageDomains || !("adminOnly" in m && m.adminOnly));

  const stmt = db.prepare(
    `INSERT INTO messages (
      id, user_id, thread_id, folder, from_email, from_name,
      to_emails, cc_emails, bcc_emails, subject, snippet,
      text_body, html_body, is_read, is_starred, message_id_header, created_at,
      auth_spf, auth_dkim, auth_dmarc
    ) VALUES (?, ?, ?, 'inbox', ?, ?, ?, '[]', '[]', ?, ?, ?, ?, ?, ?, ?, ?, 'pass', 'pass', 'pass')`
  );

  for (const s of samples) {
    stmt.run(
      crypto.randomUUID(),
      userId,
      crypto.randomUUID(),
      s.fromEmail,
      s.fromName,
      JSON.stringify([userEmail]),
      s.subject,
      s.textBody.replace(/\s+/g, " ").slice(0, 140),
      s.textBody,
      s.htmlBody,
      s.isRead,
      s.isStarred,
      `<${crypto.randomUUID()}@${domainName}>`,
      // Computed in JS: datetime('now', ?) is SQLite-only and breaks on Postgres.
      new Date(Date.now() - s.minutesAgo * 60_000)
        .toISOString()
        .replace("T", " ")
        .slice(0, 19)
    );
  }
}
