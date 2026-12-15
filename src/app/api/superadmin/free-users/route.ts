import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor, resolvePlatformRole } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { logSecurityEvent } from "@/lib/security/events";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { getAllFreeDomainNames } from "@/lib/free/domains-store";
import { getPersonalPlan, savePersonalPlan, TIER_LIMITS } from "@/lib/free/personal";
import { getScheduledDeletion, purgeUserData, scheduleAccountDeletion } from "@/lib/account/deletion";
import { listFreeUsers } from "@/lib/superadmin/free-users";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  const sp = req.nextUrl.searchParams;
  const q = sp.get("q") || "";
  const domain = sp.get("domain") || "all";
  const tier = (sp.get("tier") || "all") as "all" | "free" | "personal";
  const userStatus = (sp.get("status") || "all") as "all" | "active" | "suspended" | "deleting";
  const limit = Math.min(100, Math.max(1, Number(sp.get("limit") || 25) || 25));
  const offset = Math.max(0, Number(sp.get("offset") || 0) || 0);

  const res = listFreeUsers(db, { q, domain, tier, status: userStatus, limit, offset });
  return NextResponse.json({
    users: res.users,
    total: res.total,
    domains: getAllFreeDomainNames(db),
  });
}

const actionSchema = z.object({
  action: z.enum([
    "suspend",
    "unsuspend",
    "revoke_sessions",
    "clear_rate_limits",
    "reset_2fa",
    "grant_personal",
    "revoke_personal",
    "set_quota",
    "schedule_delete",
    "cancel_delete",
    "purge_now",
  ]),
  userId: z.string().min(1),
  reason: z.string().trim().min(5, "Give a reason (at least 5 characters).").max(500),
  verification: z.string().trim().max(500).optional(),
  days: z.number().int().min(1).max(3650).optional(),
  quotaGb: z.number().min(0.1).max(100).optional(),
});

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });

  const parsed = actionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const { action, userId, reason } = parsed.data;

  const perms = new Set(actor.permissions);
  const canAbuse = perms.has("abuse:write");
  const canOrgs = perms.has("orgs:write");
  const canBilling = perms.has("billing:write");

  if (action === "reset_2fa" || action === "set_quota") {
    if (!canOrgs) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  } else if (action === "grant_personal" || action === "revoke_personal") {
    if (!canOrgs && !canBilling) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  } else {
    if (!canAbuse && !canOrgs) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const target = db
    .prepare("SELECT id, email, role, org_id, COALESCE(status, 'active') AS status FROM users WHERE id = ?")
    .get(userId) as
    | { id: string; email: string; role: string; org_id: string; status: string }
    | undefined;

  if (!target || target.org_id !== FREE_ORG_ID) {
    return NextResponse.json({ error: "Free user not found." }, { status: 404 });
  }
  if (target.id === actor.user.id && action !== "clear_rate_limits") {
    return NextResponse.json({ error: "You can't do this to your own account." }, { status: 403 });
  }
  if (resolvePlatformRole(db, target) && actor.staffRole !== "owner") {
    return NextResponse.json({ error: "Only platform owners can change platform staff." }, { status: 403 });
  }

  const now = new Date().toISOString();
  let detail = "";

  switch (action) {
    case "suspend": {
      if (target.status === "suspended") return NextResponse.json({ error: "Already suspended." }, { status: 409 });
      db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(target.id);
      db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now, target.id);
      detail = "Account suspended by Zinq Mail support";
      break;
    }
    case "unsuspend": {
      if (target.status !== "suspended") return NextResponse.json({ error: "Not suspended." }, { status: 409 });
      if (getScheduledDeletion(db, target.id)) {
        return NextResponse.json(
          { error: "This account is scheduled for deletion. Cancel deletion first." },
          { status: 409 }
        );
      }
      db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(target.id);
      detail = "Account switched back on by Zinq Mail support";
      break;
    }
    case "revoke_sessions": {
      const res = db
        .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
        .run(now, target.id);
      detail = `All signed-in sessions ended by Zinq Mail support (${Number(res.changes || 0)})`;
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
    case "grant_personal": {
      const existing = getPersonalPlan(db, target.id);
      if (existing?.status === "active" && existing.creem_subscription_id) {
        return NextResponse.json(
          { error: "This user has an active paid Creem subscription." },
          { status: 409 }
        );
      }
      const days = parsed.data.days ?? 30;
      const periodEnd = new Date(Date.now() + days * 86400000).toISOString().replace("T", " ").slice(0, 19);
      savePersonalPlan(db, target.id, {
        status: "active",
        periodEnd,
        cancelAtPeriodEnd: true,
      });
      detail = `Zinq Personal granted for ${days} days by Zinq Mail support`;
      break;
    }
    case "revoke_personal": {
      const existing = getPersonalPlan(db, target.id);
      if (!existing || existing.status !== "active") {
        return NextResponse.json({ error: "User does not have active Zinq Personal." }, { status: 409 });
      }
      if (existing.creem_subscription_id) {
        return NextResponse.json(
          { error: "Cannot revoke a paid Creem subscription here. Cancel it in Creem." },
          { status: 409 }
        );
      }
      savePersonalPlan(db, target.id, { status: "inactive", cancelAtPeriodEnd: true });
      detail = "Granted Zinq Personal ended by Zinq Mail support";
      break;
    }
    case "set_quota": {
      const gb = parsed.data.quotaGb ?? TIER_LIMITS.free.storageBytes / 1024 ** 3;
      const bytes = Math.round(gb * 1024 * 1024 * 1024);
      db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE id = ?").run(bytes, target.id);
      detail = `Storage quota set to ${gb} GB by Zinq Mail support`;
      break;
    }
    case "schedule_delete": {
      const res = scheduleAccountDeletion(db, target);
      detail = `Account deletion scheduled for ${res.purgeAfter.slice(0, 10)} by Zinq Mail support`;
      break;
    }
    case "cancel_delete": {
      const del = getScheduledDeletion(db, target.id);
      if (!del) return NextResponse.json({ error: "No deletion scheduled." }, { status: 409 });
      db.prepare("UPDATE account_deletions SET status = 'cancelled', completed_at = ? WHERE id = ?").run(now, del.id);
      db.prepare("UPDATE users SET status = ? WHERE id = ?").run(del.prev_status || "active", target.id);
      detail = "Scheduled deletion cancelled by Zinq Mail support";
      break;
    }
    case "purge_now": {
      const out = await purgeUserData(db, target.id, { retire: true });
      recordPlatformAudit(req, actor, "free.user_purged", target.email, {
        reason,
        userId: target.id,
        messages: out.messages,
        blobs: out.blobs,
        retired: out.addresses,
      });
      return NextResponse.json({ ok: true, purged: out });
    }
  }

  logSecurityEvent(db, {
    orgId: target.org_id,
    userId: target.id,
    actorEmail: "support@zinqmail.com",
    type: "support.action",
    ip: "",
    userAgent: "",
    detail,
  });
  recordPlatformAudit(req, actor, `free.user_${action}`, target.email, {
    reason,
    verification: action === "reset_2fa" ? parsed.data.verification : undefined,
    days: action === "grant_personal" ? parsed.data.days ?? 30 : undefined,
    quotaGb: action === "set_quota" ? parsed.data.quotaGb : undefined,
    userId: target.id,
  });
  return NextResponse.json({ ok: true });
}
