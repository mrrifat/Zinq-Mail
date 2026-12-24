import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { renderSystemEmail, webmailUrl } from "./mail/system-email";
import { FREE_ORG_ID } from "./free/constants";
import type { Locale } from "../i18n/locales";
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
  role = "member",
  /** The language the person signed up in; a new account has none saved yet. */
  signupLocale?: Locale
) {
  // Only people who can change DNS get the domain setup steps.
  const canManageDomains = role === "owner" || role === "admin";
  const existing = db
    .prepare("SELECT COUNT(*) as count FROM messages WHERE user_id = ?")
    .get(userId) as { count: number };

  if (existing.count > 0) return;

  const locale = signupLocale || getUserEmailLocale(db, userId);
  const t = getEmailTranslator(locale);
  const welcomeSubject = t("welcome.subject");
  const domainSubject = t("welcome.domainSubject", { domain: domainName });
  const row = db.prepare("SELECT org_id, storage_quota_bytes FROM users WHERE id = ?").get(userId) as
    | { org_id: string; storage_quota_bytes: number | string }
    | undefined;
  // An admin joining later finds the domain already working.
  const domainRow = db.prepare("SELECT verified FROM domains WHERE name = ?").get(domainName) as { verified: number | string } | undefined;
  const needsDomainSetup = canManageDomains && Number(domainRow?.verified) !== 1;
  // Someone who signed up alone for a free address has no company behind them.
  const isFree = row?.org_id === FREE_ORG_ID;
  const settings = (tab: string) => `${webmailUrl()}/settings?tab=${tab}`;
  const importStep = { label: t("welcome.stepImport"), text: t("welcome.stepImportText"), url: settings("importexport") };
  const appsStep = { label: t("welcome.stepApps"), text: t("welcome.stepAppsText"), url: settings("apps") };
  const recoveryStep = { label: t("welcome.stepRecovery"), text: t("welcome.stepRecoveryText"), url: settings("security") };
  const teamStep = { label: t("welcome.stepTeam"), text: t("welcome.stepTeamText"), url: `${webmailUrl()}/admin` };
  const greeting = t("welcome.greeting", { name: userName });
  const intro = needsDomainSetup
    ? t("welcome.introAdmin", { domain: domainName })
    : isFree
      ? t("welcome.introFree")
      : t("welcome.introMember");
  const storage = Number(row?.storage_quota_bytes) || 0;
  const welcome = renderSystemEmail({
    locale,
    to: userEmail,
    subject: welcomeSubject,
    heading: t("welcome.heading"),
    preview: intro,
    paragraphs: [`${greeting}\n${intro}`],
    facts: [
      [t("welcome.factAddress"), userEmail],
      ...(isFree && storage > 0
        ? ([[t("welcome.factStorage"), `${Math.round((storage / 1024 ** 3) * 10) / 10} GB`]] as Array<[string, string]>)
        : []),
    ],
    action: {
      label: needsDomainSetup ? t("welcome.actionAdmin") : t("welcome.actionMember"),
      url: needsDomainSetup ? `${webmailUrl()}/admin` : webmailUrl(),
    },
    steps: {
      title: t("welcome.stepsTitle"),
      items: canManageDomains ? [teamStep, importStep, appsStep] : [importStep, appsStep, recoveryStep],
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
      snippet: intro,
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
      snippet: t("welcome.domainBody", { domain: domainName }),
      textBody: domainSetup.text,
      htmlBody: domainSetup.html,
      isRead: 0,
      isStarred: 0,
      minutesAgo: 1,
      adminOnly: true,
    },
  ];
  const samples = allSamples.filter((m) => needsDomainSetup || !("adminOnly" in m && m.adminOnly));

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
      s.snippet.slice(0, 140),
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
