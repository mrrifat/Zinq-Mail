import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isHttps } from "@/lib/security/login-flow";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import {
  createUserSession,
  hashPassword,
  SESSION_COOKIE,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { DEMO_PASSWORD, isDemoModeEnabled } from "@/lib/demo";
import { seedWelcomeMessages } from "@/lib/seed-demo";
import { getErrorT } from "@/lib/i18n-errors";

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  if (!isDemoModeEnabled()) {
    return NextResponse.json(
      { error: tErr("demoModeIsDisabled") },
      { status: 403 }
    );
  }

  const db = getDb();
  const domain = db
    .prepare("SELECT id, org_id, name FROM domains ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string; org_id: string; name: string } | undefined;

  if (!domain) {
    return NextResponse.json({ error: tErr("noDomainConfigured") }, { status: 500 });
  }

  const demoEmail = `alex@${domain.name}`;
  let user = db
    .prepare(
      "SELECT id, email, name, role, avatar_color, password_hash FROM users WHERE lower(email) = ?"
    )
    .get(demoEmail) as
    | {
        id: string;
        email: string;
        name: string;
        role: string;
        avatar_color: string;
        password_hash?: string;
      }
    | undefined;

  if (user) {
    // Only ever reuse the public demo account. A real mailbox that happens to
    // be called alex@ must not be handed to anonymous visitors.
    const isDemoAccount = await verifyPassword(
      DEMO_PASSWORD,
      user.password_hash || ""
    );
    if (!isDemoAccount) {
      return NextResponse.json(
        { error: tErr("demoIsUnavailableOnThisServer") },
        { status: 409 }
      );
    }
    if (user.role !== "member") {
      db.prepare("UPDATE users SET role = 'member' WHERE id = ?").run(user.id);
      user.role = "member";
    }
    delete user.password_hash;
  } else {
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(DEMO_PASSWORD);
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, avatar_color)
       VALUES (?, ?, 'Alex Rivera', ?, ?, ?, 'member', '#4f46e5')`
    ).run(userId, demoEmail, passwordHash, domain.org_id || "org-default", domain.id);

    createDefaultLabelsForUser(db, userId, { orgId: domain.org_id || "org-default" });
    seedWelcomeMessages(db, userId, demoEmail, "Alex Rivera", domain.name);

    user = {
      id: userId,
      email: demoEmail,
      name: "Alex Rivera",
      role: "member",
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
    secure: isHttps(req),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
