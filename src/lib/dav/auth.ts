import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getDb } from "../db";
import { verifyMailCredentials } from "../mail/mail-auth";

export interface DavUser {
  id: string;
  email: string;
  name: string;
}

export async function authenticateDavBasicAuth(
  authHeader: string | null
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

  const db = getDb();
  const user = db
    .prepare(
      "SELECT id, email, name, password_hash, status FROM users WHERE email = ?"
    )
    .get(email) as
    | { id: string; email: string; name: string; password_hash: string; status?: string }
    | undefined;

  if (!user || user.status === "suspended") return null;

  if (bcrypt.compareSync(password, user.password_hash)) {
    return { id: user.id, email: user.email, name: user.name };
  }

  const cred = await verifyMailCredentials(db, email, password);
  if (cred) {
    return { id: user.id, email: user.email, name: user.name };
  }

  return null;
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
