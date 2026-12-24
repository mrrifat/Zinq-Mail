import { isZkEnabled } from "../crypto/zk";
import crypto from "node:crypto";
import { getIndividualTier, TIER_LIMITS } from "../free/personal";
import type { DatabaseSync } from "node:sqlite";
import { hashPassword, verifyPassword } from "../auth";
import { getOrgPlanTools } from "../ee-guard";
import { getOrgSecurityPolicy, isIpAllowed } from "../security/org-policy";
import { checkRateLimit, isRateLimited } from "../rate-limit";
import { getSharedInboxMemberRole } from "./shared-inbox-settings";

export interface AuthenticatedMailUser {
  id: string;
  email: string;
  name: string;
  org_id: string;
  domain_id: string;
  role: string;
}

export interface AppPasswordRecord {
  id: string;
  name: string;
  prefix: string;
  last_used_at: string | null;
  created_at: string;
}

// Failed mail-app logins allowed before a temporary block (per account / per IP).
const MAIL_AUTH_WINDOW_MS = 15 * 60 * 1000;
const MAIL_AUTH_MAX_FAILS_PER_ACCOUNT = 10;
const MAIL_AUTH_MAX_FAILS_PER_IP = 30;

function orgEnforcesSso(db: DatabaseSync, orgId: string): boolean {
  try {
    if (!getOrgPlanTools(orgId).features.samlSso) return false;
    const row = db
      .prepare("SELECT enabled, enforce_sso FROM sso_configs WHERE org_id = ?")
      .get(orgId) as { enabled: number; enforce_sso: number } | undefined;
    return Boolean(row && Number(row.enabled) === 1 && Number(row.enforce_sso) === 1);
  } catch {
    return false;
  }
}

/**
 * Verifies SMTP/IMAP/DAV credentials against the user's account password or
 * any App Password belonging to that user. Rejects suspended/disabled users.
 *
 * - Accounts with 2FA on, or in an organisation that enforces SSO, must use an
 *   App Password: the main password alone would skip the second factor.
 * - Repeated failures are blocked per account and per client IP so passwords
 *   can't be guessed through the mail ports.
 */
export async function verifyMailCredentials(
  db: DatabaseSync,
  username: string,
  password: string,
  options: { ip?: string; service?: "imap" | "smtp" | "dav" } = {}
): Promise<AuthenticatedMailUser | null> {
  const email = username.trim().toLowerCase();
  if (!email || !password) return null;

  const accountKey = `mailauth:acct:${email}`;
  const ipKey = options.ip ? `mailauth:ip:${options.ip}` : "";
  if (
    isRateLimited(accountKey, MAIL_AUTH_MAX_FAILS_PER_ACCOUNT) ||
    (ipKey && isRateLimited(ipKey, MAIL_AUTH_MAX_FAILS_PER_IP))
  ) {
    return null;
  }

  const fail = (): null => {
    checkRateLimit(accountKey, MAIL_AUTH_MAX_FAILS_PER_ACCOUNT, MAIL_AUTH_WINDOW_MS);
    if (ipKey) {
      checkRateLimit(ipKey, MAIL_AUTH_MAX_FAILS_PER_IP, MAIL_AUTH_WINDOW_MS);
    }
    return null;
  };

  const user = db
    .prepare(
      `SELECT id, email, name, org_id, domain_id, role, status, password_hash, totp_enabled
       FROM users WHERE email = ?`
    )
    .get(email) as
    | (AuthenticatedMailUser & {
        status: string;
        password_hash: string;
        totp_enabled: number | null;
      })
    | undefined;

  if (!user || user.status !== "active") {
    return fail();
  }

  // Mail apps (IMAP/SMTP) per individual tier; see TIER_LIMITS. Both tiers
  // allow them today; sending limits still apply through sendEmail.
  const tier = getIndividualTier(db, user);
  if ((options.service === "imap" || options.service === "smtp") && tier && !TIER_LIMITS[tier].mailApps) {
    return null;
  }

  // Zero-knowledge mailboxes are webmail only: mail apps would need the server
  // to read stored mail.
  if ((options.service === "imap" || options.service === "smtp") && isZkEnabled(db, user.id)) {
    return null;
  }

  const authed: AuthenticatedMailUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    org_id: user.org_id,
    domain_id: user.domain_id,
    role: user.role,
  };

  // Organisation policy: approved networks only, and 2FA-required orgs
  // accept App Passwords only (the main password would skip the second factor).
  const orgPolicy = getOrgSecurityPolicy(db, user.org_id);
  if (options.ip && !isIpAllowed(options.ip, orgPolicy.ipAllowlist)) {
    return fail();
  }

  const appPasswordOnly =
    Number(user.totp_enabled) === 1 ||
    orgPolicy.require2fa ||
    orgEnforcesSso(db, user.org_id || "org-default");

  if (!appPasswordOnly && (await verifyPassword(password, user.password_hash))) {
    return authed;
  }

  const appPasswords = db
    .prepare(
      "SELECT id, token_hash FROM app_passwords WHERE user_id = ?"
    )
    .all(user.id) as Array<{ id: string; token_hash: string }>;

  for (const ap of appPasswords) {
    if (await verifyPassword(password, ap.token_hash)) {
      db.prepare(
        "UPDATE app_passwords SET last_used_at = datetime('now') WHERE id = ?"
      ).run(ap.id);
      return authed;
    }
  }

  return fail();
}

/**
 * Checks whether an authenticated mailbox user is allowed to send as `fromEmail`
 * (their primary address, an alias targeting them, or a shared inbox they belong to).
 */
export function canSendAs(
  db: DatabaseSync,
  userId: string,
  userEmail: string,
  fromEmail: string
): boolean {
  const cleanFrom = fromEmail.trim().toLowerCase();
  const cleanUser = userEmail.trim().toLowerCase();
  if (!cleanFrom) return false;
  if (cleanFrom === cleanUser) return true;

  const alias = db
    .prepare("SELECT id, type, targets FROM aliases WHERE address = ?")
    .get(cleanFrom) as
    | { id: string; type: string; targets: string }
    | undefined;

  if (!alias) return false;
  // Held names (free plan) can't be sent from.
  if (alias.type === "reserved") return false;

  if (alias.type === "shared" || alias.type === "shared_inbox") {
    const member = db
      .prepare(
        "SELECT 1 FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?"
      )
      .get(alias.id, userId);
    if (!member) return false;
    return getSharedInboxMemberRole(db, alias.id, userId) !== "readonly";
  }

  try {
    const targets = JSON.parse(alias.targets || "[]") as string[];
    return targets.some((t) => t.toLowerCase() === cleanUser);
  } catch {
    return false;
  }
}

export async function createAppPassword(
  db: DatabaseSync,
  userId: string,
  name: string
): Promise<{ id: string; name: string; prefix: string; token: string }> {
  const raw = crypto.randomBytes(15).toString("base64url").slice(0, 20);
  const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
  const id = crypto.randomUUID();
  const prefix = formatted.slice(0, 5);
  const tokenHash = await hashPassword(formatted);

  db.prepare(
    `INSERT INTO app_passwords (id, user_id, name, token_hash, prefix)
     VALUES (?, ?, ?, ?, ?)`
  ).run(id, userId, name.trim() || "Mail App", tokenHash, prefix);

  return { id, name: name.trim() || "Mail App", prefix, token: formatted };
}

export function listAppPasswords(
  db: DatabaseSync,
  userId: string
): AppPasswordRecord[] {
  return db
    .prepare(
      `SELECT id, name, prefix, last_used_at, created_at
       FROM app_passwords
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(userId) as unknown as AppPasswordRecord[];
}

export function revokeAppPassword(
  db: DatabaseSync,
  userId: string,
  appPasswordId: string
): boolean {
  const res = db
    .prepare("DELETE FROM app_passwords WHERE id = ? AND user_id = ?")
    .run(appPasswordId, userId);
  return Number(res.changes) > 0;
}
