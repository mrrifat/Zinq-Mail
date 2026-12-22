import type { NextRequest } from "next/server";
import type { DatabaseSync } from "node:sqlite";
import { SITE_URL } from "@/lib/marketing/site";
import { describeUserAgent } from "./login-alerts";

/**
 * Passkeys (WebAuthn): sign in with Face ID, Touch ID, Windows Hello or a
 * security key, without a password. Side table, created lazily.
 */

export interface PasskeyRow {
  id: string; // credential id, base64url
  user_id: string;
  public_key: string; // base64url
  counter: number;
  transports: string; // JSON array
  name: string;
  created_at: string;
  last_used_at: string | null;
}

const readyDbs = new WeakSet<object>();

export function ensurePasskeysTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports TEXT NOT NULL DEFAULT '[]',
      name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT
    )`
  ).run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys (user_id)").run();
  readyDbs.add(db);
}

export function hasPasskey(db: DatabaseSync, userId: string): boolean {
  ensurePasskeysTable(db);
  return Boolean(db.prepare("SELECT 1 AS x FROM passkeys WHERE user_id = ? LIMIT 1").get(userId));
}

/** A passkey is a second factor on its own (device + biometric or PIN), so it counts as 2FA. */
export function hasSecondFactor(db: DatabaseSync, user: { id: string; totp_enabled?: number | null }): boolean {
  return Number(user.totp_enabled) === 1 || hasPasskey(db, user.id);
}

/** SQL condition: the users row aliased "u" has neither an authenticator app nor a passkey. */
export const NO_SECOND_FACTOR_SQL =
  "(u.totp_enabled IS NULL OR u.totp_enabled != 1) AND NOT EXISTS (SELECT 1 FROM passkeys p WHERE p.user_id = u.id)";

export function listPasskeys(db: DatabaseSync, userId: string): PasskeyRow[] {
  ensurePasskeysTable(db);
  return db
    .prepare(
      "SELECT id, user_id, public_key, counter, transports, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at ASC"
    )
    .all(userId) as unknown as PasskeyRow[];
}

export function getPasskey(db: DatabaseSync, credentialId: string): PasskeyRow | undefined {
  ensurePasskeysTable(db);
  return db
    .prepare(
      "SELECT id, user_id, public_key, counter, transports, name, created_at, last_used_at FROM passkeys WHERE id = ?"
    )
    .get(credentialId) as PasskeyRow | undefined;
}

export function savePasskey(
  db: DatabaseSync,
  p: { id: string; userId: string; publicKey: string; counter: number; transports: string[]; name: string }
) {
  ensurePasskeysTable(db);
  db.prepare(
    "INSERT INTO passkeys (id, user_id, public_key, counter, transports, name) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(p.id, p.userId, p.publicKey, p.counter, JSON.stringify(p.transports || []), p.name.slice(0, 60));
}

export function touchPasskey(db: DatabaseSync, credentialId: string, counter: number) {
  db.prepare("UPDATE passkeys SET counter = ?, last_used_at = datetime('now') WHERE id = ?").run(counter, credentialId);
}

export function deletePasskey(db: DatabaseSync, userId: string, credentialId: string): boolean {
  ensurePasskeysTable(db);
  const res = db.prepare("DELETE FROM passkeys WHERE id = ? AND user_id = ?").run(credentialId, userId);
  return Number(res.changes) > 0;
}

/**
 * Passkey domain (WebAuthn "RP ID"). On the hosted site this is the main site
 * host (zinqmail.com), so one passkey works on app.zinqmail.com,
 * mail.zinqmail.com and any later webmail host. Elsewhere it is the host the
 * browser is on. ZINQ_WEBAUTHN_RP_ID overrides both.
 */
export function passkeyRpId(hostname: string, siteUrl: string = SITE_URL): string {
  const explicit = (process.env.ZINQ_WEBAUTHN_RP_ID || "").trim().toLowerCase();
  if (explicit) return explicit;
  let site = "";
  try {
    site = new URL(siteUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    site = "";
  }
  if (site && (hostname === site || hostname.endsWith(`.${site}`))) return site;
  return hostname;
}

/** Browsers refuse a passkey on a host outside its domain, such as a company's own mail.<domain> address. */
export function passkeysWorkOn(hostname: string): boolean {
  const rpId = passkeyRpId(hostname);
  return hostname === rpId || hostname.endsWith(`.${rpId}`);
}

/** Relying party for the host the browser is on. */
export function relyingParty(req: NextRequest): { rpID: string; origin: string; rpName: string } {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host).split(",")[0].trim();
  const hostname = host.split(":")[0].toLowerCase();
  const proto = (req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.replace(":", "")) || "https";
  return {
    rpID: passkeyRpId(hostname),
    origin: `${proto}://${host}`,
    rpName: "Zinq Mail",
  };
}

/** Short plain reason for the security log ("different address", ...). */
export function passkeyFailureKind(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || "");
  if (/RP ID|origin/i.test(msg)) return "made for a different address";
  if (/counter/i.test(msg)) return "looked copied";
  if (/user verification/i.test(msg)) return "device did not confirm the person";
  if (/challenge/i.test(msg)) return "expired request";
  return "check failed";
}

/** Plain-words reason for a failed passkey check, from the WebAuthn library's error. */
export function passkeyFailureMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || "");
  if (/RP ID|origin/i.test(msg)) {
    return "This passkey was made for a different Zinq Mail address. Sign in with your password, then remove it in Settings > Security and add it again.";
  }
  if (/counter/i.test(msg)) {
    return "This passkey looks like a copy of another one, so we stopped it. Sign in with your password and add the passkey again.";
  }
  if (/user verification|verified/i.test(msg)) {
    return "Your device didn't confirm it was you (fingerprint, face or PIN). Try again.";
  }
  if (/challenge/i.test(msg)) {
    return "This sign-in request expired. Try again.";
  }
  return "The passkey could not be verified. Sign in with your password, then remove the passkey in Settings > Security and add it again.";
}

// A challenge can be used once. Kept in memory: tokens expire in 5 minutes anyway.
const usedChallenges = new Map<string, number>();
export function consumeChallenge(challenge: string): boolean {
  const now = Date.now();
  for (const [c, exp] of usedChallenges) if (exp < now) usedChallenges.delete(c);
  if (usedChallenges.has(challenge)) return false;
  usedChallenges.set(challenge, now + 10 * 60_000);
  return true;
}

/** Friendly default name from the browser, like "Chrome on macOS". */
export function defaultPasskeyName(userAgent: string): string {
  const d = describeUserAgent(userAgent);
  return d === "an unknown device" ? "Passkey" : d;
}
