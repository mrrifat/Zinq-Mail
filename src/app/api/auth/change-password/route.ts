import { orgPasswordError } from "@/lib/security/password-policy";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { completeLogin, verifyFlowToken } from "@/lib/security/login-flow";
import { getMustChangePassword, setMustChangePassword } from "@/lib/admin/invites";
import { logSecurityEvent } from "@/lib/security/events";
import { getErrorT } from "@/lib/i18n-errors";

const changeSchema = z.object({
  flowToken: z.string().min(1),
  newPassword: z.string().min(10, "Password must be at least 10 characters").max(128),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`change-password:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: tErr("tooManyAttemptsRetryIn", { seconds: rl.retryAfterSec }) },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = changeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  const flow = await verifyFlowToken(parsed.data.flowToken, "password-change");
  if (!flow?.userId) {
    return NextResponse.json(
      { error: tErr("thisPasswordChangeLinkExpiredSign") },
      { status: 401 }
    );
  }

  const db = getDb();
  const user = db
    .prepare(
      "SELECT id, email, name, org_id, role, status, avatar_color FROM users WHERE id = ?"
    )
    .get(flow.userId) as
    | {
        id: string;
        email: string;
        name: string;
        org_id: string;
        role: string;
        status: string;
        avatar_color: string;
      }
    | undefined;

  if (!user || user.status === "suspended") {
    return NextResponse.json({ error: tErr("accountNotAvailable") }, { status: 403 });
  }

  // The link works once: only while the account is still waiting for its new password.
  if (!getMustChangePassword(db, user.id)) {
    return NextResponse.json({ error: tErr("thisPasswordChangeLinkExpiredSign") }, { status: 401 });
  }

  const policyError = orgPasswordError(db, user.org_id, parsed.data.newPassword);
  if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });

  const newHash = await hashPassword(parsed.data.newPassword);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, user.id);
  setMustChangePassword(db, user.id, false);

  logSecurityEvent(db, {
    orgId: user.org_id || "org-default",
    userId: user.id,
    actorEmail: user.email,
    type: "password.changed",
    ip,
    userAgent: req.headers.get("user-agent") || "",
  });

  return completeLogin(db, req, user);
}
