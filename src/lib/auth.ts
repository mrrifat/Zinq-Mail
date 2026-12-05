import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getDb, getDbPath } from "./db";

export const SESSION_COOKIE = "envelo_session";

const globalForSecret = globalThis as unknown as {
  __enveloJwtSecret?: Uint8Array;
};

function getJwtSecret(): Uint8Array {
  if (globalForSecret.__enveloJwtSecret) {
    return globalForSecret.__enveloJwtSecret;
  }

  let secretStr = process.env.ENVELO_JWT_SECRET;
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
  globalForSecret.__enveloJwtSecret = encoded;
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
}): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("14d")
    .sign(getJwtSecret());
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  domain_id: string;
  role: string;
  signature: string;
  avatar_color: string;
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
    const user = db
      .prepare(
        "SELECT id, email, name, domain_id, role, signature, avatar_color FROM users WHERE id = ?"
      )
      .get(userId) as SessionUser | undefined;

    return user || null;
  } catch {
    return null;
  }
}
