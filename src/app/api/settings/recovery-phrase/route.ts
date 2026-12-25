import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, verifyPassword } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security/events";
import {
  generateRecoveryPhrase,
  hasUserRecoveryPhrase,
  setUserRecoveryPhrase,
} from "@/lib/security/account-recovery";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const rl = checkRateLimit(`recovery-phrase:${user.id}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: tErr("tooManyAttemptsPleaseTryAgain") },
      { status: 429 }
    );
  }
  return NextResponse.json({ configured: hasUserRecoveryPhrase(user.id) });
}

const postSchema = z.object({
  currentPassword: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const rl = checkRateLimit(`recovery-phrase:${user.id}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: tErr("tooManyAttemptsPleaseTryAgain") },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("currentPasswordRequired") }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT password_hash FROM users WHERE id = ?")
    .get(user.id) as { password_hash: string } | undefined;

  if (!row || !(await verifyPassword(parsed.data.currentPassword, row.password_hash))) {
    return NextResponse.json({ error: tErr("currentPasswordIsIncorrect") }, { status: 403 });
  }

  const phrase = generateRecoveryPhrase();
  setUserRecoveryPhrase(user.id, phrase);
  logSecurityEvent(db, {
    orgId: user.org_id || "org-default",
    userId: user.id,
    actorEmail: user.email,
    type: "2fa.recovery_regenerated",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
    detail: "Generated 12-word account recovery phrase",
  });
  return NextResponse.json({ phrase });
}
