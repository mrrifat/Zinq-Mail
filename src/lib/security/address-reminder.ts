import type { DatabaseSync } from "node:sqlite";
import { getEmailTranslator, resolveEmailLocale } from "../mail/email-i18n";
import { sendSystemEmail, webmailUrl, type SystemEmail } from "../mail/system-email";
import { getUserPreferences } from "../settings/preferences";

/**
 * "Forgot your address?" on the recovery page: the person types their recovery
 * email and gets a list of the accounts that use it. The list only ever goes to
 * that address, never back to the browser.
 */

export interface RecoverableAccount {
  id: string;
  email: string;
}

/** Active accounts whose saved recovery email is exactly this address. */
export function accountsWithRecoveryEmail(db: DatabaseSync, rawEmail: string): RecoverableAccount[] {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return [];
  // The text match only narrows the list ("_" and "%" match too much);
  // the saved setting itself decides.
  const rows = db
    .prepare(
      `SELECT u.id, u.email FROM users u
       JOIN user_preferences p ON p.user_id = u.id
       WHERE u.status = 'active' AND LOWER(p.preferences_json) LIKE ?
       ORDER BY u.email`
    )
    .all(`%"recoveryemail":%${email}%`) as unknown as RecoverableAccount[];
  return rows
    .filter((r) => (getUserPreferences(db, r.id).recoveryEmail || "").trim().toLowerCase() === email)
    .map((r) => ({ id: r.id, email: r.email }));
}

/** The email with the list, or null when no account uses this address. */
export function buildAddressReminder(db: DatabaseSync, rawEmail: string): SystemEmail | null {
  const accounts = accountsWithRecoveryEmail(db, rawEmail);
  if (!accounts.length) return null;
  const locale = resolveEmailLocale(getUserPreferences(db, accounts[0].id).language);
  const t = getEmailTranslator(locale);
  return {
    locale,
    to: rawEmail.trim().toLowerCase(),
    fallbackDomain: accounts[0].email.split("@")[1],
    subject: t("addressReminder.subject"),
    heading: t("addressReminder.heading"),
    // The addresses stay out of the preview line, which phones show on a locked screen.
    preview: t("addressReminder.preview"),
    paragraphs: [t("addressReminder.body", { count: accounts.length })],
    bullets: accounts.map((a) => a.email),
    action: { label: t("addressReminder.action"), url: webmailUrl() },
    footnote: t("addressReminder.footnote"),
    sentBecause: t("addressReminder.sentBecause"),
  };
}

export async function sendAddressReminder(db: DatabaseSync, rawEmail: string): Promise<boolean> {
  const mail = buildAddressReminder(db, rawEmail);
  return mail ? sendSystemEmail(mail) : false;
}
