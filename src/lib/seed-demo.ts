import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export function seedWelcomeMessages(
  db: DatabaseSync,
  userId: string,
  userEmail: string,
  userName: string,
  domainName: string
) {
  const existing = db
    .prepare("SELECT COUNT(*) as count FROM messages WHERE user_id = ?")
    .get(userId) as { count: number };

  if (existing.count > 0) return;

  const samples = [
    {
      fromEmail: `hello@${domainName}`,
      fromName: "Zinq Mail Team",
      subject: "Welcome to Zinq Mail — Your self-hosted email is live!",
      textBody: `Hi ${userName},\n\nWelcome to Zinq Mail! Your mailbox (${userEmail}) is ready.\n\nHere is what you can do right now:\n- Compose and send emails with automatic DKIM signing\n- Add your own custom domains and verify MX, SPF, DKIM & DMARC records\n- Organize threads with labels, stars, search, and dark/light mode\n\nEnjoy sovereign, fast email hosting.\n\n— The Zinq Mail Team`,
      htmlBody: `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6">
        <h2 style="margin:0 0 12px">Welcome to Zinq Mail</h2>
        <p>Hi <strong>${userName}</strong>,</p>
        <p>Your self-hosted mailbox (<code>${userEmail}</code>) is live and ready.</p>
        <ul>
          <li><strong>Compose &amp; Send</strong> with automatic RSA-2048 DKIM signing</li>
          <li><strong>Custom Domains</strong> with built-in MX, SPF, DKIM &amp; DMARC DNS setup</li>
          <li><strong>Modern Webmail</strong> with threads, labels, attachments, and studio themes</li>
        </ul>
        <p style="margin-top:20px;opacity:0.75">— The Zinq Mail Team</p>
      </div>`,
      isRead: 0,
      isStarred: 1,
      minutesAgo: 2,
    },
    {
      fromEmail: `security@${domainName}`,
      fromName: "Zinq Mail Security",
      subject: "DKIM & DNS setup checklist for your domain",
      textBody: `Your domain ${domainName} has an RSA-2048 DKIM keypair generated automatically.\n\nOpen Settings -> Domains in Zinq Mail to copy your MX, SPF, DKIM, and DMARC records and run a live DNS check.`,
      htmlBody: `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6">
        <p>Your domain <strong>${domainName}</strong> already has an <strong>RSA-2048 DKIM</strong> keypair generated.</p>
        <p>Open <strong>Domains &amp; DNS</strong> in the sidebar to copy your MX, SPF, DKIM, and DMARC records and verify them live.</p>
      </div>`,
      isRead: 0,
      isStarred: 0,
      minutesAgo: 35,
    },
    {
      fromEmail: "notifications@github.com",
      fromName: "GitHub",
      subject: "[zinq/zinq] Starred your self-hosted email repository",
      textBody: `Hey ${userName}, your open-source email hosting project Zinq Mail is ready to push to GitHub. Check out the README.md and docker-compose.yml for one-command deployment.`,
      htmlBody: `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6">
        <p>Hey <strong>${userName}</strong>,</p>
        <p>Your open-source email hosting project <strong>Zinq Mail</strong> includes a production <code>Dockerfile</code>, <code>docker-compose.yml</code>, and built-in SMTP server.</p>
      </div>`,
      isRead: 1,
      isStarred: 0,
      minutesAgo: 180,
    },
  ];

  const stmt = db.prepare(
    `INSERT INTO messages (
      id, user_id, thread_id, folder, from_email, from_name,
      to_emails, cc_emails, bcc_emails, subject, snippet,
      text_body, html_body, is_read, is_starred, message_id_header, created_at
    ) VALUES (?, ?, ?, 'inbox', ?, ?, ?, '[]', '[]', ?, ?, ?, ?, ?, ?, ?, ?)`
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
