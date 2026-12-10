import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/**
 * Business sign-up asks for an address the person can already receive mail
 * at and proves it with a 6-digit code, like Google Workspace, Zoho and
 * Fastmail. That address becomes the owner's recovery email and the
 * organisation's billing contact, since the new mailbox can't receive mail
 * until DNS is set up.
 */

const CODE_TTL_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_WINDOW = 3;
const CODE_WINDOW_MS = 10 * 60_000;

const readyDbs = new WeakSet<object>();

export function ensureSignupVerifyTables(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS signup_email_codes (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )`
  ).run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_signup_email_codes_email ON signup_email_codes(email)").run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS org_contacts (
      org_id TEXT PRIMARY KEY,
      contact_email TEXT NOT NULL,
      verified_at TEXT NOT NULL
    )`
  ).run();
  readyDbs.add(db);
}

export function normalizeContactEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashCode(id: string, code: string): string {
  return crypto.createHash("sha256").update(`${id}:${code}`).digest("hex");
}

export type IssueResult = { ok: true; code: string } | { ok: false; error: string };

/** Creates a new code for this address. Returns it so the caller can email it. */
export function issueSignupCode(db: DatabaseSync, rawEmail: string, now = Date.now()): IssueResult {
  ensureSignupVerifyTables(db);
  const email = normalizeContactEmail(rawEmail);
  const since = new Date(now - CODE_WINDOW_MS).toISOString();
  const recent = db
    .prepare("SELECT COUNT(*) AS n FROM signup_email_codes WHERE email = ? AND created_at > ?")
    .get(email, since) as { n: number | string };
  if (Number(recent.n) >= MAX_CODES_PER_WINDOW) {
    return { ok: false, error: "Too many codes sent to this address. Wait 10 minutes and try again." };
  }
  // Old codes for this address stop working once a new one is sent. The rows
  // stay until they expire so the send limit above still counts them.
  db.prepare("DELETE FROM signup_email_codes WHERE email = ? AND expires_at <= ?").run(email, new Date(now).toISOString());
  db.prepare("UPDATE signup_email_codes SET attempts = ? WHERE email = ?").run(MAX_ATTEMPTS, email);
  const id = crypto.randomUUID();
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  db.prepare(
    `INSERT INTO signup_email_codes (id, email, code_hash, attempts, created_at, expires_at)
     VALUES (?, ?, ?, 0, ?, ?)`
  ).run(id, email, hashCode(id, code), new Date(now).toISOString(), new Date(now + CODE_TTL_MS).toISOString());
  return { ok: true, code };
}

/** Checks a code against the newest live one for this address. Single use. */
export function verifySignupCode(db: DatabaseSync, rawEmail: string, rawCode: string, now = Date.now()): boolean {
  ensureSignupVerifyTables(db);
  const email = normalizeContactEmail(rawEmail);
  const code = rawCode.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return false;
  const row = db
    .prepare(
      `SELECT id, code_hash, attempts FROM signup_email_codes
       WHERE email = ? AND expires_at > ? AND attempts < ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(email, new Date(now).toISOString(), MAX_ATTEMPTS) as { id: string; code_hash: string; attempts: number | string } | undefined;
  if (!row || Number(row.attempts) >= MAX_ATTEMPTS) return false;
  db.prepare("UPDATE signup_email_codes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
  const expected = Buffer.from(row.code_hash, "hex");
  const given = Buffer.from(hashCode(row.id, code), "hex");
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
  db.prepare("DELETE FROM signup_email_codes WHERE email = ?").run(email);
  return true;
}

export function saveOrgContact(db: DatabaseSync, orgId: string, email: string) {
  ensureSignupVerifyTables(db);
  db.prepare(
    `INSERT INTO org_contacts (org_id, contact_email, verified_at) VALUES (?, ?, ?)
     ON CONFLICT(org_id) DO UPDATE SET contact_email = excluded.contact_email, verified_at = excluded.verified_at`
  ).run(orgId, normalizeContactEmail(email), new Date().toISOString());
}

/** Code key for confirming a recovery address, kept apart from sign-up codes. */
export function recoveryCodeKey(userId: string, email: string): string {
  return `recovery:${userId}:${normalizeContactEmail(email)}`;
}

export function getOrgContact(db: DatabaseSync, orgId: string): string | null {
  ensureSignupVerifyTables(db);
  const row = db.prepare("SELECT contact_email FROM org_contacts WHERE org_id = ?").get(orgId) as
    | { contact_email: string }
    | undefined;
  return row?.contact_email || null;
}

function escapeHtml(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export async function sendSignupCodeEmail(
  to: string,
  name: string,
  code: string,
  purpose: "signup" | "recovery" = "signup"
): Promise<boolean> {
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim();
  const greeting = name.trim() ? `Hi ${name.trim()},` : "Hi,";
  const ignore =
    purpose === "recovery"
      ? "If you didn't add this address to a Zinq Mail account, you can ignore this email."
      : "If you didn't try to sign up for Zinq Mail, you can ignore this email.";
  const textBody = `${greeting}\n\nYour Zinq Mail verification code is ${code}\n\nIt expires in 15 minutes. ${ignore}\n\nZinq Mail`;
  const htmlBody = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111827;max-width:480px">
<p>${escapeHtml(greeting)}</p>
<p>Your Zinq Mail verification code is</p>
<p style="font-size:24px;font-weight:600;letter-spacing:4px;margin:8px 0 16px">${code}</p>
<p style="font-size:13px;color:#4B5563">It expires in 15 minutes. ${escapeHtml(ignore)}</p>
</div>`;
  try {
    const { deliverViaTransport } = await import("../mail/outbound-queue");
    await deliverViaTransport({
      fromEmail: `no-reply@${domain}`,
      fromName: "Zinq Mail",
      to: [to],
      cc: [],
      bcc: [],
      recipients: [to],
      subject: `${code} is your Zinq Mail verification code`,
      textBody,
      htmlBody,
      messageIdHeader: `<${crypto.randomUUID()}@zinq-signup>`,
      inReplyTo: "",
      attachments: [],
    });
    return true;
  } catch (err) {
    console.error("[Signup] could not send verification code", err);
    return false;
  }
}
