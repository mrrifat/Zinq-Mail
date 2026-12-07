import crypto from "node:crypto";
import { getDb } from "../db";
import { verifyMailCredentials } from "../mail/mail-auth";

export interface DavUser {
  id: string;
  email: string;
  name: string;
}

export async function authenticateDavBasicAuth(
  authHeader: string | null,
  ip?: string
): Promise<DavUser | null> {
  if (!authHeader || !authHeader.startsWith("Basic ")) return null;
  let decoded = "";
  try {
    decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8");
  } catch {
    return null;
  }

  const colonIdx = decoded.indexOf(":");
  if (colonIdx <= 0) return null;
  const email = decoded.slice(0, colonIdx).trim().toLowerCase();
  const password = decoded.slice(colonIdx + 1);

  // Same rules as IMAP/SMTP: App Password required with 2FA/SSO, and
  // repeated failures are blocked.
  const cred = await verifyMailCredentials(getDb(), email, password, { ip });
  if (!cred) return null;
  return { id: cred.id, email: cred.email, name: cred.name };
}

export function ensureDefaultCalendar(userId: string): {
  id: string;
  name: string;
  color: string;
  ctag: string;
} {
  const db = getDb();
  const existing = db
    .prepare("SELECT id, name, color, ctag FROM calendars WHERE user_id = ? LIMIT 1")
    .get(userId) as
    | { id: string; name: string; color: string; ctag: string }
    | undefined;
  if (existing) return existing;

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO calendars (id, user_id, name, color, timezone, ctag)
     VALUES (?, ?, 'Personal', '#4f46e5', 'UTC', '1')`
  ).run(id, userId);

  return { id, name: "Personal", color: "#4f46e5", ctag: "1" };
}
