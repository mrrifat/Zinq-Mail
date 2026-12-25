import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, verifyPassword } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  buildTotpUri,
  generateTotpSecret,
  verifyTotpCode,
} from "@/lib/totp";
import { logUserEvent } from "@/lib/security/events";
import { getOrgSecurityPolicy } from "@/lib/security/org-policy";
import {
  deleteRecoveryCodes,
  generateRecoveryCodes,
  verifyAndConsumeRecoveryCode,
} from "@/lib/security/recovery-codes";
import { getErrorT } from "@/lib/i18n-errors";

export async function POST() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (user.totp_enabled === 1 && getOrgSecurityPolicy(getDb(), user.org_id).require2fa) {
    return NextResponse.json(
      { error: tErr("twoFactorAuthenticationIsAlreadyOn2") },
      { status: 409 }
    );
  }

  const secret = generateTotpSecret();
  const db = getDb();
  db.prepare(
    "UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?"
  ).run(secret, user.id);

  return NextResponse.json({
    secret,
    uri: buildTotpUri(user.email, secret),
  });
}

const enableSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter a 6-digit code"),
});

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json();
  const parsed = enableSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid code" },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare("SELECT totp_secret FROM users WHERE id = ?")
    .get(user.id) as { totp_secret: string } | undefined;

  if (!row?.totp_secret) {
    return NextResponse.json(
      { error: tErr("generateA2faSecretFirst") },
      { status: 400 }
    );
  }

  if (!verifyTotpCode(row.totp_secret, parsed.data.code)) {
    return NextResponse.json(
      { error: "Invalid authenticator code" },
      { status: 400 }
    );
  }

  db.prepare("UPDATE users SET totp_enabled = 1 WHERE id = ?").run(user.id);
  const recoveryCodes = generateRecoveryCodes(db, user.id);
  logUserEvent(db, user, "2fa.enabled", req.headers);
  return NextResponse.json({ ok: true, totpEnabled: true, recoveryCodes });
}

const disableSchema = z.object({
  password: z.string().min(1),
  // A code from the authenticator app, or one backup recovery code.
  code: z.string().max(64).optional(),
});

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const rl = checkRateLimit(`settings-2fa-del:${user.id}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: tErr("tooManyAttemptsPleaseTryAgain") },
      { status: 429 }
    );
  }

  const body = await req.json();
  const parsed = disableSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("currentPasswordRequired") },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare("SELECT password_hash, totp_secret, totp_enabled FROM users WHERE id = ?")
    .get(user.id) as { password_hash: string; totp_secret: string | null; totp_enabled: number | null } | undefined;

  if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
    return NextResponse.json({ error: tErr("incorrectPassword") }, { status: 401 });
  }

  if (getOrgSecurityPolicy(db, user.org_id).require2fa) {
    return NextResponse.json(
      { error: tErr("yourOrganisationRequiresTwoFactorAuthentication3") },
      { status: 403 }
    );
  }

  // Turning 2FA off needs the second step too, so a stolen password alone can't remove it.
  if (Number(row.totp_enabled) === 1) {
    const code = String(parsed.data.code || "").trim();
    const ok =
      (/^\d{6}$/.test(code.replace(/\s+/g, "")) && verifyTotpCode(row.totp_secret || "", code)) ||
      (code.length >= 8 && verifyAndConsumeRecoveryCode(db, user.id, code));
    if (!ok) {
      return NextResponse.json(
        { error: code ? "That code isn't right. Use the 6-digit code from your authenticator app, or a backup code." : "Enter the 6-digit code from your authenticator app." },
        { status: 401 }
      );
    }
  }

  db.prepare(
    "UPDATE users SET totp_enabled = 0, totp_secret = '' WHERE id = ?"
  ).run(user.id);
  deleteRecoveryCodes(db, user.id);
  logUserEvent(db, user, "2fa.disabled", req.headers);

  return NextResponse.json({ ok: true, totpEnabled: false });
}
