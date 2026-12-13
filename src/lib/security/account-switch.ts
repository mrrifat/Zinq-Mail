/**
 * Account switching: one browser can stay signed in to a few accounts and
 * move between them without typing the password again.
 *
 * The active account is the normal session cookie. The others are kept in
 * a second HttpOnly cookie as their own session tokens. Every token is a
 * real session: it is checked against the sessions table each time, so
 * "sign out other devices", a suspension or a password reset still ends it.
 * Nothing here lets one account act as another.
 */
import { jwtVerify } from "jose";
import type { DatabaseSync } from "node:sqlite";
import { getJwtSecret } from "../auth";

export const ACCOUNTS_COOKIE = "zinq_accounts";
export const MAX_EXTRA_ACCOUNTS = 4;

export interface SwitchAccount {
  userId: string;
  email: string;
  name: string;
  avatarColor: string;
}

/** The account a session token belongs to, or null when the token or its session is no longer good. */
export async function accountForToken(db: DatabaseSync, token: string): Promise<SwitchAccount | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const userId = payload.userId as string | undefined;
    const sessionId = payload.jti;
    if (!userId || !sessionId) return null;
    const sess = db.prepare("SELECT revoked_at FROM sessions WHERE id = ? AND user_id = ?").get(sessionId, userId) as
      | { revoked_at: string | null }
      | undefined;
    if (!sess || sess.revoked_at) return null;
    const user = db.prepare("SELECT id, email, name, avatar_color, status FROM users WHERE id = ?").get(userId) as
      | { id: string; email: string; name: string; avatar_color: string; status: string }
      | undefined;
    if (!user || user.status !== "active") return null;
    return { userId: user.id, email: user.email, name: user.name, avatarColor: user.avatar_color };
  } catch {
    return null;
  }
}

export function parseAccountsCookie(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === "string" && t.length < 2000).slice(0, MAX_EXTRA_ACCOUNTS) : [];
  } catch {
    return [];
  }
}

/** The other accounts still signed in on this browser, with the token for each. Dead tokens are dropped. */
export async function resolveExtraAccounts(
  db: DatabaseSync,
  tokens: string[],
  activeUserId: string
): Promise<Array<SwitchAccount & { token: string }>> {
  const out: Array<SwitchAccount & { token: string }> = [];
  for (const token of tokens) {
    const account = await accountForToken(db, token);
    if (!account || account.userId === activeUserId || out.some((a) => a.userId === account.userId)) continue;
    out.push({ ...account, token });
  }
  return out.slice(0, MAX_EXTRA_ACCOUNTS);
}

/**
 * The cookie value after `newActiveUserId` becomes the active account: the
 * previous active token joins the list and the new active one leaves it.
 */
export async function nextAccountsCookie(
  db: DatabaseSync,
  tokens: string[],
  previousActiveToken: string | undefined,
  newActiveUserId: string
): Promise<string> {
  const all = previousActiveToken ? [previousActiveToken, ...tokens] : tokens;
  const kept = await resolveExtraAccounts(db, all, newActiveUserId);
  return JSON.stringify(kept.map((a) => a.token));
}
