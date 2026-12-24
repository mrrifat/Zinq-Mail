import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE, getSessionUser, verifyPassword } from "@/lib/auth";
import { removeMailgunDomain } from "@/lib/mail/mailgun-domains";
import { checkRateLimit } from "@/lib/rate-limit";
import { verifyTotpCode } from "@/lib/totp";
import { verifyAndConsumeRecoveryCode } from "@/lib/security/recovery-codes";
import { logSecurityEvent } from "@/lib/security/events";
import { requestMeta } from "@/lib/security/login-flow";
import { recordAdminAudit } from "@/lib/admin-audit";
import {
  ORG_DELETE_GRACE_DAYS,
  canDeleteOrg,
  cancelOrgDeletion,
  getScheduledOrgDeletion,
  orgNameMatches,
} from "@/lib/account/org-deletion";
import { requestOrgDeletion } from "@/lib/account/org-deletion-request";

export const dynamic = "force-dynamic";

/** Admin > Settings > Delete organisation. Owners only. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "owner") return NextResponse.json({ error: "Only owners can do this" }, { status: 403 });
  const db = getDb();
  const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(user.org_id) as { name: string } | undefined;
  const scheduled = getScheduledOrgDeletion(db, user.org_id);
  return NextResponse.json({
    allowed: canDeleteOrg(user.org_id),
    orgName: org?.name || "",
    graceDays: ORG_DELETE_GRACE_DAYS,
    has2fa: user.totp_enabled === 1,
    scheduled: scheduled ? { purgeAfter: scheduled.purge_after, requestedBy: scheduled.requested_by, kind: scheduled.requested_kind } : null,
  });
}

const schema = z.object({
  password: z.string().min(1),
  totpCode: z.string().optional(),
  confirmName: z.string().min(1),
  immediate: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "owner") return NextResponse.json({ error: "Only owners can do this" }, { status: 403 });
  const db = getDb();
  if (!canDeleteOrg(user.org_id)) return NextResponse.json({ error: "This organisation can't be deleted" }, { status: 403 });

  const rl = checkRateLimit(`org-delete:${user.id}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your password and the organisation name." }, { status: 400 });
  if (!orgNameMatches(db, user.org_id, parsed.data.confirmName)) {
    return NextResponse.json({ error: "The name doesn't match your organisation." }, { status: 400 });
  }
  const row = db.prepare("SELECT password_hash, totp_secret FROM users WHERE id = ?").get(user.id) as
    | { password_hash: string; totp_secret: string }
    | undefined;
  if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
    return NextResponse.json({ error: "Wrong password." }, { status: 401 });
  }
  if (user.totp_enabled === 1) {
    const code = (parsed.data.totpCode || "").trim();
    if (!code) return NextResponse.json({ error: "Enter your 2FA code.", requires2fa: true }, { status: 401 });
    const ok = (/^\d{6}$/.test(code) && verifyTotpCode(row.totp_secret, code)) || verifyAndConsumeRecoveryCode(db, user.id, code);
    if (!ok) return NextResponse.json({ error: "Wrong 2FA code.", requires2fa: true }, { status: 401 });
  }

  const immediate = Boolean(parsed.data.immediate);
  const result = await requestOrgDeletion(
    db,
    user.org_id,
    { email: user.email, kind: "owner" },
    { immediate, removeFromMailgun: removeMailgunDomain }
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  if (result.deletedNow) {
    const res = NextResponse.json({ ok: true, deletedNow: true, emailed: result.emailed });
    res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  }

  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "org.deletion_scheduled",
    ...requestMeta(req),
    detail: `purge after ${result.row.purge_after}`,
  });
  recordAdminAudit(db, { orgId: user.org_id, actorId: user.id, actorEmail: user.email, action: "org.deletion_scheduled", target: user.org_id });
  return NextResponse.json({ ok: true, purgeAfter: result.row.purge_after, emailed: result.emailed });
}

/** Cancel a scheduled deletion. Owners only; not one platform staff started. */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "owner") return NextResponse.json({ error: "Only owners can do this" }, { status: 403 });
  const db = getDb();
  const scheduled = getScheduledOrgDeletion(db, user.org_id);
  if (!scheduled) return NextResponse.json({ error: "Nothing to cancel" }, { status: 404 });
  if (scheduled.requested_kind === "staff") {
    return NextResponse.json({ error: "Zinq Mail support scheduled this. Contact support@zinqmail.com." }, { status: 403 });
  }
  if (scheduled.requested_kind === "plan_ended") {
    return NextResponse.json({ error: "Your plan has ended. Choose a plan in Billing to keep your data." }, { status: 409 });
  }
  cancelOrgDeletion(db, user.org_id);
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "org.deletion_cancelled",
    ...requestMeta(req),
  });
  recordAdminAudit(db, { orgId: user.org_id, actorId: user.id, actorEmail: user.email, action: "org.deletion_cancelled", target: user.org_id });
  return NextResponse.json({ ok: true });
}
