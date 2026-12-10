import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { logSecurityEvent } from "@/lib/security/events";
import { getScheduledDeletion } from "@/lib/account/deletion";
import { ensureInviteTables, generateInviteToken, sendInviteEmail, type InviteRecord } from "@/lib/admin/invites";
import { webmailUrl } from "@/lib/mail/system-email";

export const dynamic = "force-dynamic";

const schema = z.object({
  action: z.enum(["resend_invite", "reset_2fa", "suspend", "unsuspend", "clear_rate_limits"]),
  userId: z.string().optional(),
  inviteId: z.string().optional(),
  reason: z.string().trim().min(5, "Give a reason (at least 5 characters).").max(500),
  verification: z.string().trim().max(500).optional(),
});

interface Target {
  id: string;
  email: string;
  role: string;
  org_id: string;
  status: string;
}

/**
 * Support actions on one person. Every action needs a written reason; a 2FA
 * reset also needs how their identity was checked. Only platform owners may
 * act on an organisation owner. Each action is written to the platform audit
 * log and to the person's own security log.
 */
export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const { action, reason } = parsed.data;
  const db = getDb();

  if (action === "resend_invite") {
    ensureInviteTables(db);
    const invite = db
      .prepare(
        `SELECT id, org_id, domain_id, email, name, role, personal_email, quota_bytes, invited_by, expires_at, accepted_at, revoked_at, created_at
         FROM org_invites WHERE id = ?`
      )
      .get(parsed.data.inviteId || "") as InviteRecord | undefined;
    if (!invite || invite.accepted_at || invite.revoked_at) {
      return NextResponse.json({ error: "Invite not found" }, { status: 404 });
    }
    const { rawToken, tokenHash } = generateInviteToken();
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    db.prepare("UPDATE org_invites SET token_hash = ?, expires_at = ? WHERE id = ?").run(tokenHash, expiresAt, invite.id);
    const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(invite.org_id) as { name?: string } | undefined;
    const mail = await sendInviteEmail({
      personalEmail: invite.personal_email,
      recipientName: invite.name,
      mailboxEmail: invite.email,
      orgName: org?.name || "your organisation",
      inviterName: "Zinq Mail support",
      inviteUrl: `${webmailUrl().replace(/\/+$/, "")}/invite/${rawToken}`,
    });
    recordPlatformAudit(req, actor, "support.resend_invite", invite.email, { reason, orgId: invite.org_id, sent: mail.sent });
    return NextResponse.json({ ok: true, emailSent: mail.sent });
  }

  const target = db
    .prepare("SELECT id, email, role, org_id, COALESCE(status, 'active') AS status FROM users WHERE id = ?")
    .get(parsed.data.userId || "") as Target | undefined;
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (target.role === "owner" && actor.staffRole !== "owner") {
    return NextResponse.json({ error: "Only platform owners can change an organisation owner." }, { status: 403 });
  }
  if (target.id === actor.user.id && action !== "clear_rate_limits") {
    return NextResponse.json({ error: "You can't do this to your own account." }, { status: 403 });
  }

  const now = new Date().toISOString();
  let detail = "";
  switch (action) {
    case "reset_2fa": {
      const how = (parsed.data.verification || "").trim();
      if (how.length < 5) {
        return NextResponse.json({ error: "Say how you checked who they are." }, { status: 400 });
      }
      db.prepare("UPDATE users SET totp_enabled = 0, totp_secret = '' WHERE id = ?").run(target.id);
      for (const table of ["totp_recovery_codes", "passkeys"]) {
        try {
          db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(target.id);
        } catch {
          /* table not created yet */
        }
      }
      db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now, target.id);
      detail = "Two-factor sign-in and passkeys removed by Zinq Mail support";
      break;
    }
    case "suspend": {
      if (target.status === "suspended") return NextResponse.json({ error: "Already suspended" }, { status: 409 });
      db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(target.id);
      db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now, target.id);
      detail = "Account suspended by Zinq Mail support";
      break;
    }
    case "unsuspend": {
      if (target.status !== "suspended") return NextResponse.json({ error: "Not suspended" }, { status: 409 });
      if (getScheduledDeletion(db, target.id)) {
        return NextResponse.json(
          { error: "This account is waiting to be deleted. The person can cancel that by signing in." },
          { status: 409 }
        );
      }
      db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(target.id);
      detail = "Account switched back on by Zinq Mail support";
      break;
    }
    case "clear_rate_limits": {
      const email = target.email.toLowerCase();
      const res = db
        .prepare("DELETE FROM rate_limits WHERE key LIKE ? OR key LIKE ? OR key LIKE ?")
        .run(`%:${email}`, `%:${target.id}`, `%:${target.id}:%`);
      detail = `Sign-in limits cleared by Zinq Mail support (${Number(res.changes || 0)})`;
      break;
    }
  }

  logSecurityEvent(db, {
    orgId: target.org_id,
    userId: target.id,
    actorEmail: "support@zinqmail.com",
    type: "support.action",
    // The person sees this entry; the staff member's own IP stays out of it.
    ip: "",
    userAgent: "",
    detail,
  });
  recordPlatformAudit(req, actor, `support.${action}`, target.email, {
    reason,
    verification: action === "reset_2fa" ? parsed.data.verification : undefined,
    userId: target.id,
  });
  return NextResponse.json({ ok: true });
}
