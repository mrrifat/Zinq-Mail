import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import {
  createUserSession,
  hashPassword,
  SESSION_COOKIE,
  signSessionToken,
} from "@/lib/auth";
import { seedWelcomeMessages } from "@/lib/seed-demo";

export async function POST() {
  if (process.env.ZINQ_DEMO_MODE === "false") {
    return NextResponse.json(
      { error: "Demo mode is disabled" },
      { status: 403 }
    );
  }

  const db = getDb();
  const domain = db
    .prepare("SELECT id, org_id, name FROM domains ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string; org_id: string; name: string } | undefined;

  if (!domain) {
    return NextResponse.json({ error: "No domain configured" }, { status: 500 });
  }

  const demoEmail = `alex@${domain.name}`;
  let user = db
    .prepare(
      "SELECT id, email, name, role, avatar_color FROM users WHERE lower(email) = ?"
    )
    .get(demoEmail) as
    | {
        id: string;
        email: string;
        name: string;
        role: string;
        avatar_color: string;
      }
    | undefined;

  if (!user) {
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword("zinq-demo");
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, avatar_color)
       VALUES (?, ?, 'Alex Rivera', ?, ?, ?, 'owner', '#4f46e5')`
    ).run(userId, demoEmail, passwordHash, domain.org_id || "org-default", domain.id);

    createDefaultLabelsForUser(db, userId);
    seedWelcomeMessages(db, userId, demoEmail, "Alex Rivera", domain.name);

    user = {
      id: userId,
      email: demoEmail,
      name: "Alex Rivera",
      role: "owner",
      avatar_color: "#4f46e5",
    };
  }

  const sessionId = createUserSession(user.id, { userAgent: "Demo Browser" });
  const token = await signSessionToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    sessionId,
  });

  const res = NextResponse.json({ user });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
