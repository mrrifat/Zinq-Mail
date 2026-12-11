import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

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

  const brand = `font-family:'Inter',system-ui,-apple-system,sans-serif;line-height:1.6;color:#11151B`;
  const allSamples = [
    {
      fromEmail: "hello@zinqmail.com",
      fromName: "Zinq Mail",
      subject: "Welcome to Zinq Mail: your mailbox is ready",
      textBody: `Hi ${userName},\n\nWelcome to Zinq Mail. Your mailbox (${userEmail}) is ready.\n\nWhat you can do now:\n- Send and receive mail, signed so it lands in the inbox\n${canManageDomains ? "- Add your own domain: Domains & DNS walks you through it step by step\n" : ""}- Use your mail on your phone or desktop app\n\nThe Zinq Mail team`,
      htmlBody: `<div style="${brand}">
        <h2 style="margin:0 0 12px">Welcome to Zinq Mail</h2>
        <p>Hi <strong>${userName}</strong>,</p>
        <p>Your mailbox (<code>${userEmail}</code>) is ready.</p>
        <ul>
          <li><strong>Send and receive</strong> mail, signed so it lands in the inbox</li>
          ${canManageDomains ? "<li><strong>Add your own domain</strong>: Domains &amp; DNS walks you through it step by step</li>" : ""}
          <li><strong>Use any device</strong>: webmail, phone and desktop apps</li>
        </ul>
        <p style="margin-top:20px;color:#5A6370">The Zinq Mail team</p>
      </div>`,
      isRead: 0,
      isStarred: 1,
      minutesAgo: 2,
    },
    {
      fromEmail: "hello@zinqmail.com",
      fromName: "Zinq Mail",
      subject: `Finish setting up ${domainName}`,
      textBody: `To receive and send mail as @${domainName}, add a few DNS records at the company that runs your domain.\n\nOpen Domains & DNS and press "Connect automatically", or follow the steps one by one: MX, SPF, DKIM and DMARC. Each step says what the record does and checks it for you.`,
      htmlBody: `<div style="${brand}">
        <p>To receive and send mail as <strong>@${domainName}</strong>, add a few DNS records at the company that runs your domain.</p>
        <p>Open <strong>Domains &amp; DNS</strong> and press <strong>Connect automatically</strong>, or follow the steps one by one: MX, SPF, DKIM and DMARC. Each step says what the record does and checks it for you.</p>
      </div>`,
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
