import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getDb, getDbPath } from "./db";

export const SESSION_COOKIE = "zinq_session";

const globalForSecret = globalThis as unknown as {
  __zinqJwtSecret?: Uint8Array;
};

function getJwtSecret(): Uint8Array {
  if (globalForSecret.__zinqJwtSecret) {
    return globalForSecret.__zinqJwtSecret;
  }

  let secretStr = process.env.ZINQ_JWT_SECRET;
  if (!secretStr) {
    const secretFile = path.join(path.dirname(getDbPath()), ".jwt_secret");
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    if (fs.existsSync(secretFile)) {
      secretStr = fs.readFileSync(secretFile, "utf8").trim();
    } else {
      secretStr = crypto.randomBytes(48).toString("hex");
      fs.writeFileSync(secretFile, secretStr, { mode: 0o600 });
    }
  }

  const encoded = new TextEncoder().encode(secretStr);
  globalForSecret.__zinqJwtSecret = encoded;
  return encoded;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signSessionToken(payload: {
  userId: string;
  email: string;
  role: string;
  sessionId?: string;
}): Promise<string> {
  const jwt = new SignJWT({
    userId: payload.userId,
    email: payload.email,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("14d");

  if (payload.sessionId) {
    jwt.setJti(payload.sessionId);
  }
  return jwt.sign(getJwtSecret());
}

export function createUserSession(
  userId: string,
  meta?: { userAgent?: string; ip?: string }
): string {
  const db = getDb();
  const sessionId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO sessions (id, user_id, user_agent, ip)
     VALUES (?, ?, ?, ?)`
  ).run(
    sessionId,
    userId,
    (meta?.userAgent || "").slice(0, 200),
    (meta?.ip || "").slice(0, 64)
  );
  return sessionId;
}

export function revokeSession(sessionId: string, userId: string) {
  const db = getDb();
  db.prepare(
    "UPDATE sessions SET revoked_at = datetime('now') WHERE id = ? AND user_id = ?"
  ).run(sessionId, userId);
}

export function revokeOtherSessions(currentSessionId: string, userId: string) {
  const db = getDb();
  db.prepare(
    "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND id != ? AND revoked_at IS NULL"
  ).run(userId, currentSessionId);
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  domain_id: string;
  role: string;
  signature: string;
  avatar_color: string;
  totp_enabled: number;
  sessionId?: string;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE)?.value;
    if (!token) return null;

    const { payload } = await jwtVerify(token, getJwtSecret());
    const userId = payload.userId as string | undefined;
    if (!userId) return null;

    const db = getDb();
    const sessionId = payload.jti;
    if (sessionId) {
      const sess = db
        .prepare(
          "SELECT id, revoked_at FROM sessions WHERE id = ? AND user_id = ?"
        )
        .get(sessionId, userId) as
        | { id: string; revoked_at: string | null }
        | undefined;
      if (!sess || sess.revoked_at) {
        return null;
      }
      db.prepare(
        "UPDATE sessions SET last_seen_at = datetime('now') WHERE id = ?"
      ).run(sessionId);
    }

    const user = db
      .prepare(
        "SELECT id, email, name, domain_id, role, signature, avatar_color, totp_enabled FROM users WHERE id = ?"
      )
      .get(userId) as Omit<SessionUser, "sessionId"> | undefined;

    if (!user) return null;
    return { ...user, sessionId };
  } catch {
    return null;
  }
}
