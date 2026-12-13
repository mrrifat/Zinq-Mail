import crypto from "node:crypto";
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

function escapeHtml(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendInviteEmail(input: {
  personalEmail: string;
  recipientName: string;
  mailboxEmail: string;
  orgName: string;
  inviterName: string;
  inviteUrl: string;
}): Promise<{ sent: boolean; error?: string }> {
  const domain = (
    process.env.ZINQ_SYSTEM_MAIL_DOMAIN ||
    process.env.ZINQ_DEFAULT_DOMAIN ||
    "zinqmail.com"
  ).trim();
  const fromEmail = `no-reply@${domain}`;
  const subject = `You are invited to ${input.orgName} on Zinq Mail`;
  const textBody = [
    `Hi ${input.recipientName},`,
    "",
    `${input.inviterName} invited you to join ${input.orgName} on Zinq Mail.`,
    `Your new email address will be: ${input.mailboxEmail}`,
    "",
    "Set your password and activate your mailbox using this one-time link (valid for 7 days):",
    input.inviteUrl,
    "",
    "If you were not expecting this invitation, you can ignore this email.",
    "",
    "Zinq Mail",
  ].join("\n");

  const htmlBody = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111827;max-width:520px">
<p>Hi ${escapeHtml(input.recipientName)},</p>
<p><strong>${escapeHtml(input.inviterName)}</strong> invited you to join <strong>${escapeHtml(input.orgName)}</strong> on Zinq Mail.</p>
<p>Your new email address will be <strong>${escapeHtml(input.mailboxEmail)}</strong>.</p>
<p style="margin:20px 0">
  <a href="${escapeHtml(input.inviteUrl)}" style="display:inline-block;background:#C94A1E;color:#FFFFFF;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:6px">Accept invitation</a>
</p>
<p style="font-size:13px;color:#4B5563">This one-time link expires in 7 days. If the button does not work, copy and paste this URL into your browser:<br>${escapeHtml(input.inviteUrl)}</p>
<p style="font-size:12px;color:#6B7280">If you were not expecting this invitation, you can ignore this email.</p>
</div>`;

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
