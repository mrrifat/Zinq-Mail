import crypto from "node:crypto";
import { isHttps, keepOtherAccounts } from "@/lib/security/login-flow";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import {
  createUserSession,
  hashPassword,
  SESSION_COOKIE,
  signSessionToken,
} from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { isOpenSignupAllowed } from "@/lib/edition";
import { seedWelcomeMessages } from "@/lib/seed-demo";
import { getErrorT } from "@/lib/i18n-errors";

const registerSchema = z.object({
  name: z.string().min(1).max(80),
  username: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Only letters, numbers, ., _, - allowed"),
  domainId: z.string().min(1),
  password: z.string().min(6).max(128),
});

const AVATAR_COLORS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
];

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  try {
    const ip = getClientIp(req.headers);
    const rl = checkRateLimit(`register:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: tErr("tooManySignupAttemptsRetryIn", { seconds: rl.retryAfterSec }) },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const db = getDb();
    const userCount = (
      db.prepare("SELECT COUNT(*) as count FROM users").get() as {
        count: number;
      }
    ).count;

    // Lock public signup once an admin exists unless explicitly enabled
    if (userCount > 0 && !isOpenSignupAllowed()) {
      return NextResponse.json(
        {
          error:
            tErr("publicSignupIsDisabledAskYour"),
        },
        { status: 403 }
      );
    }

    const domain = db
      .prepare("SELECT id, org_id, name, verified FROM domains WHERE id = ?")
      .get(parsed.data.domainId) as
      | { id: string; org_id: string; name: string; verified: number }
      | undefined;

    if (!domain) {
      return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
    }

    if (userCount > 0 && domain.verified !== 1) {
      return NextResponse.json(
        { error: tErr("cannotRegisterOnAnUnverifiedDomain") },
        { status: 403 }
      );
    }

    const email = `${parsed.data.username.toLowerCase()}@${domain.name}`;
    const existing = db
      .prepare("SELECT id FROM users WHERE lower(email) = ?")
      .get(email);

    if (existing) {
      return NextResponse.json(
        { error: tErr("thatEmailAddressIsAlreadyTaken") },
        { status: 409 }
      );
    }

    const userId = crypto.randomUUID();
    const role = userCount === 0 ? "owner" : "member";
    const org = db
      .prepare("SELECT default_quota_bytes FROM organisations WHERE id = ?")
      .get(domain.org_id || "org-default") as
      | { default_quota_bytes: number }
      | undefined;
    const quotaBytes = org?.default_quota_bytes ?? 5368709120;
    const passwordHash = await hashPassword(parsed.data.password);
    const avatarColor =
      AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, storage_quota_bytes, avatar_color)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      email,
      parsed.data.name.trim(),
      passwordHash,
      domain.org_id || "org-default",
      domain.id,
      role,
      quotaBytes,
      avatarColor
    );

    createDefaultLabelsForUser(db, userId, { orgId: domain.org_id || "org-default" });
    seedWelcomeMessages(db, userId, email, parsed.data.name.trim(), domain.name, role);

    const sessionId = createUserSession(userId, {
      userAgent: req.headers.get("user-agent") || "",
      ip,
    });

    const token = await signSessionToken({ userId, email, role, sessionId });
    const res = NextResponse.json({
      user: {
        id: userId,
        email,
        name: parsed.data.name.trim(),
        role,
        avatar_color: avatarColor,
      },
    });

    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isHttps(req),
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    // Signed up while signed in to another account: keep that one for switching.
    await keepOtherAccounts(db, req, res, userId);

    return res;
  } catch (err) {
    console.error("[Register Error]", err);
    return NextResponse.json(
      { error: tErr("failedToCreateAccount") },
      { status: 500 }
    );
  }
}
