import { orgPasswordError } from "@/lib/security/password-policy";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import {
  getSessionUser,
  hashPassword,
  revokeOtherSessions,
  verifyPassword,
} from "@/lib/auth";
import { recordEeAuditIfActive } from "@/lib/ee-guard";
import { checkRateLimit } from "@/lib/rate-limit";
import { logUserEvent } from "@/lib/security/events";
import { getErrorT } from "@/lib/i18n-errors";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
  revokeOthers: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const rl = checkRateLimit(`settings-pw:${user.id}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: tErr("tooManyPasswordAttemptsPleaseTry") },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: tErr("invalidJson") }, { status: 400 });
  }

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("newPasswordMustBeAtLeast") },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare("SELECT password_hash FROM users WHERE id = ?")
    .get(user.id) as { password_hash: string } | undefined;

  if (!row) {
    return NextResponse.json({ error: tErr("userNotFound") }, { status: 404 });
  }

  const valid = await verifyPassword(parsed.data.currentPassword, row.password_hash);
  if (!valid) {
    return NextResponse.json(
      { error: tErr("currentPasswordIsIncorrect") },
      { status: 403 }
    );
  }

  const policyError = orgPasswordError(db, user.org_id, parsed.data.newPassword);
  if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });

  const nextHash = await hashPassword(parsed.data.newPassword);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
    nextHash,
    user.id
  );

  if (parsed.data.revokeOthers && user.sessionId) {
    revokeOtherSessions(user.sessionId, user.id);
  }

  recordEeAuditIfActive(user.org_id, {
    actorId: user.id,
    actorEmail: user.email,
    action: "auth.password_changed",
    target: user.id,
    metadata: { revokeOthers: Boolean(parsed.data.revokeOthers) },
  });

  logUserEvent(db, user, "password.changed", req.headers);
  return NextResponse.json({ ok: true });
}
