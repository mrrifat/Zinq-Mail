import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { renderSystemEmail, webmailUrl } from "./mail/system-email";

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

  const welcome = renderSystemEmail({
    to: userEmail,
    subject: "Welcome to Zinq Mail: your mailbox is ready",
    paragraphs: [
      `Hi ${userName},`,
      "Your mailbox is ready. Send and receive mail, use the calendar and contacts, and connect your phone or desktop mail app.",
      canManageDomains
        ? "To finish setting up your organisation, open Domains & DNS and follow the step-by-step checks."
        : "Your organisation has already set up this address for you. Your mail is waiting in your inbox.",
    ],
    facts: [["Mailbox", userEmail]],
    action: {
      label: canManageDomains ? "Open your admin console" : "Open your inbox",
      url: canManageDomains ? `${webmailUrl()}/admin` : webmailUrl(),
    },
    sentBecause: "You got this because your new Zinq Mail mailbox was created.",
  });

  const domainSetup = renderSystemEmail({
    to: userEmail,
    subject: `Finish setting up ${domainName}`,
    paragraphs: [
      `To receive and send mail as @${domainName}, add a few DNS records at the company that runs your domain.`,
      'Open Domains & DNS and press "Connect automatically", or follow the steps one by one: MX, SPF, DKIM and DMARC. Each step says what the record does and checks it for you.',
    ],
    action: { label: "Open Domains & DNS", url: `${webmailUrl()}/admin` },
    sentBecause: `You got this because you manage ${domainName} on Zinq Mail.`,
  });

  const allSamples = [
    {
      fromEmail: "hello@zinqmail.com",
      fromName: "Zinq Mail",
      subject: "Welcome to Zinq Mail: your mailbox is ready",
      textBody: welcome.text,
      htmlBody: welcome.html,
      isRead: 0,
      isStarred: 1,
      minutesAgo: 2,
    },
    {
      fromEmail: "hello@zinqmail.com",
      fromName: "Zinq Mail",
      subject: `Finish setting up ${domainName}`,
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
