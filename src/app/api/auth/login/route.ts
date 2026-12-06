import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import {
  createUserSession,
  SESSION_COOKIE,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { verifyTotpCode } from "@/lib/totp";
import { getOrgEnterpriseStatus, recordEeAuditIfActive } from "@/lib/ee-guard";
import { getSsoConfig } from "@ee/sso";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
    const rl = checkRateLimit(`login:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many login attempts. Retry in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid email and password required" },
        { status: 400 }
      );
    }

    const db = getDb();
    const user = db
      .prepare(
        "SELECT id, email, name, org_id, password_hash, role, status, avatar_color, totp_enabled, totp_secret FROM users WHERE lower(email) = ?"
      )
      .get(parsed.data.email.toLowerCase()) as
      | {
          id: string;
          email: string;
          name: string;
          org_id: string;
          password_hash: string;
          role: string;
          status: string;
          avatar_color: string;
          totp_enabled: number;
          totp_secret: string;
        }
      | undefined;

    if (!user) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (user.status === "suspended") {
      return NextResponse.json(
        { error: "This mailbox is suspended. Contact your administrator." },
        { status: 403 }
      );
    }

    const orgId = user.org_id || "org-default";
    const eeStatus = getOrgEnterpriseStatus(orgId);
    if (eeStatus.active && eeStatus.features.samlSso) {
      const sso = getSsoConfig(db, orgId);
      if (sso.enabled && sso.enforce_sso) {
        return NextResponse.json(
          {
            error: "Single Sign-On (SSO) is enforced for your organisation.",
            enforceSso: true,
          },
          { status: 403 }
        );
      }
    }

    const valid = await verifyPassword(parsed.data.password, user.password_hash);
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (user.totp_enabled === 1) {
      if (!parsed.data.totpCode) {
        return NextResponse.json(
          {
            requires2fa: true,
            error: "Enter your 6-digit authenticator code",
          },
          { status: 401 }
        );
      }
      if (!verifyTotpCode(user.totp_secret, parsed.data.totpCode)) {
        return NextResponse.json(
          { requires2fa: true, error: "Invalid 2FA code" },
          { status: 401 }
        );
      }
    }

    const sessionId = createUserSession(user.id, {
      userAgent: req.headers.get("user-agent") || "",
      ip,
    });

    const token = await signSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      sessionId,
    });

    recordEeAuditIfActive(orgId, {
      actorId: user.id,
      actorEmail: user.email,
      action: "auth.login",
      target: user.email,
      ip,
    });

    const res = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        avatar_color: user.avatar_color,
      },
    });

    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });

    return res;
  } catch (err) {
    console.error("[Login Error]", err);
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}
