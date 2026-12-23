import crypto from "node:crypto";
import { renderSystemEmail } from "../mail/system-email";
import { getEmailTranslator, resolveEmailLocale } from "../mail/email-i18n";
import type { Locale } from "../../i18n/locales";
import type { DatabaseSync } from "node:sqlite";

const ensuredDbs = new WeakSet<object>();

export function ensureInviteTables(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS org_invites (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      domain_id TEXT NOT NULL,
      email TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      personal_email TEXT NOT NULL,
      quota_bytes INTEGER NOT NULL DEFAULT 5368709120,
      token_hash TEXT NOT NULL,
      invited_by TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_org_invites_org ON org_invites(org_id);
    CREATE INDEX IF NOT EXISTS idx_org_invites_token ON org_invites(token_hash);
    CREATE TABLE IF NOT EXISTS user_security_flags (
      user_id TEXT PRIMARY KEY,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  ensuredDbs.add(db);
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateInviteToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashInviteToken(rawToken) };
}

export interface InviteRecord {
  id: string;
  org_id: string;
  domain_id: string;
  email: string;
  name: string;
  role: string;
  personal_email: string;
  quota_bytes: number;
  invited_by: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export function listPendingInvites(db: DatabaseSync, orgId: string): InviteRecord[] {
  ensureInviteTables(db);
  return db
    .prepare(
      `SELECT id, org_id, domain_id, email, name, role, personal_email, quota_bytes,
              invited_by, expires_at, accepted_at, revoked_at, created_at
       FROM org_invites
       WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL
       ORDER BY created_at DESC`
    )
    .all(orgId) as unknown as InviteRecord[];
}

export function getValidInviteByToken(
  db: DatabaseSync,
  rawToken: string
): (InviteRecord & { org_name: string }) | null {
  ensureInviteTables(db);
  const hash = hashInviteToken(rawToken);
  const row = db
    .prepare(
      `SELECT i.id, i.org_id, i.domain_id, i.email, i.name, i.role, i.personal_email,
              i.quota_bytes, i.invited_by, i.expires_at, i.accepted_at, i.revoked_at, i.created_at,
              COALESCE(o.name, 'Your organisation') as org_name
       FROM org_invites i
       LEFT JOIN organisations o ON o.id = i.org_id
       WHERE i.token_hash = ?`
    )
    .get(hash) as (InviteRecord & { org_name: string }) | undefined;

  if (!row) return null;
  if (row.accepted_at || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return row;
}

export function setMustChangePassword(
  db: DatabaseSync,
  userId: string,
  required: boolean
): void {
  ensureInviteTables(db);
  const flag = required ? 1 : 0;
  db.prepare(
    `INSERT INTO user_security_flags (user_id, must_change_password, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       must_change_password = excluded.must_change_password,
       updated_at = datetime('now')`
  ).run(userId, flag);
}

export function getMustChangePassword(db: DatabaseSync, userId: string): boolean {
  ensureInviteTables(db);
  const row = db
    .prepare("SELECT must_change_password FROM user_security_flags WHERE user_id = ?")
    .get(userId) as { must_change_password: number } | undefined;
  return row?.must_change_password === 1;
}

export async function sendInviteEmail(input: {
  personalEmail: string;
  recipientName: string;
  mailboxEmail: string;
  orgName: string;
  inviterName: string;
  inviteUrl: string;
  /** The company's own logo at the top of the email, when its plan includes it. */
  brand?: { name: string; logoUrl: string };
  locale?: Locale;
}): Promise<{ sent: boolean; error?: string }> {
  const domain = (
    process.env.ZINQ_SYSTEM_MAIL_DOMAIN ||
    process.env.ZINQ_DEFAULT_DOMAIN ||
    "zinqmail.com"
  ).trim();
  const locale = resolveEmailLocale(input.locale);
  const t = getEmailTranslator(locale);
  const fromEmail = `no-reply@${domain}`;
  const subject = t("invite.subject", { orgName: input.orgName });
  const textBody = [
    t("invite.greeting", { name: input.recipientName }),
    "",
    t("invite.invited", { inviterName: input.inviterName, orgName: input.orgName }),
    t("invite.newAddressText", { mailboxEmail: input.mailboxEmail }),
    "",
    t("invite.activateText"),
    input.inviteUrl,
    "",
    t("invite.ignoreText"),
    "",
    "Zinq Mail",
  ].join("\n");

  const { html: htmlBody } = renderSystemEmail({
    locale,
    subject,
    brand: input.brand,
    paragraphs: [
      t("invite.greeting", { name: input.recipientName }),
      t("invite.invitedHtml", { inviterName: input.inviterName, orgName: input.orgName, mailboxEmail: input.mailboxEmail }),
    ],
    action: { label: t("invite.action"), url: input.inviteUrl },
    footnote: t("invite.footnote", { url: input.inviteUrl }),
    sentBecause: t("invite.sentBecause", { inviterName: input.inviterName }),
  });
  try {
    const { deliverViaTransport } = await import("../mail/outbound-queue");
    const id = crypto.randomUUID();
    await deliverViaTransport({
      fromEmail,
      fromName: "Zinq Mail",
      to: [input.personalEmail],
      cc: [],
      bcc: [],
      recipients: [input.personalEmail],
      subject,
      textBody,
      htmlBody,
      messageIdHeader: `<${id}@zinq-invite>`,
      inReplyTo: "",
      attachments: [],
    });
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : "Failed to send invite email",
    };
  }
}
