import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, verifyPassword } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { logUserEvent } from "@/lib/security/events";
import {
  countRemainingRecoveryCodes,
  generateRecoveryCodes,
} from "@/lib/security/recovery-codes";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const remaining =
    user.totp_enabled === 1 ? countRemainingRecoveryCodes(db, user.id) : 0;

  return NextResponse.json({
    totpEnabled: user.totp_enabled === 1,
    remaining,
  });
}

const regenerateSchema = z.object({
  password: z.string().min(1, "Current password is required"),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const rl = checkRateLimit(`settings-2fa-rec:${user.id}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: tErr("tooManyAttemptsPleaseTryAgain") },
      { status: 429 }
    );
  }

  if (user.totp_enabled !== 1) {
    return NextResponse.json(
      { error: tErr("enableTwoFactorAuthenticationBeforeGenerating") },
      { status: 400 }
    );
  }

  const parsed = regenerateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Current password is required" },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare("SELECT password_hash FROM users WHERE id = ?")
    .get(user.id) as { password_hash: string } | undefined;

  if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
    return NextResponse.json({ error: tErr("incorrectPassword") }, { status: 401 });
  }

  const codes = generateRecoveryCodes(db, user.id);
  logUserEvent(db, user, "2fa.recovery_regenerated", req.headers);

  return NextResponse.json({
    ok: true,
    codes,
    remaining: codes.length,
  });
}
