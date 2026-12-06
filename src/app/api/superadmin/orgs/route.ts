import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isCommunityEdition } from "@/lib/edition";
import { ZINQ_PLANS, type PlanId } from "@/lib/cloud/plans";
import { getClientIp } from "@/lib/rate-limit";
import { recordEeAuditIfActive } from "@/lib/ee-guard";

function isSuperAdminAllowed(
  req: NextRequest,
  user: { email: string; org_id: string; role: string; totp_enabled: number }
): { ok: boolean; reason?: string } {
  const configured = (process.env.ZINQ_SUPERADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const isListed =
    configured.length > 0
      ? configured.includes(user.email.toLowerCase())
      : user.org_id === "org-default" && user.role === "owner";

  if (!isListed) return { ok: false, reason: "Forbidden" };

  if (
    process.env.ZINQ_SUPERADMIN_REQUIRE_2FA !== "false" &&
    user.totp_enabled !== 1
  ) {
    return { ok: false, reason: "Super-admin requires 2FA enabled" };
  }

  const allowedIps = (process.env.ZINQ_SUPERADMIN_IPS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedIps.length > 0) {
    const ip = getClientIp(req.headers);
    if (!allowedIps.includes(ip)) {
      return { ok: false, reason: "IP not in super-admin allow-list" };
    }
  }

  return { ok: true };
}

export async function GET(req: NextRequest) {
  if (isCommunityEdition()) {
    return NextResponse.json(
      { error: "Super-admin is only available in Cloud/Free editions" },
      { status: 403 }
    );
  }
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const check = isSuperAdminAllowed(req, user);
  if (!check.ok) {
    return NextResponse.json({ error: check.reason }, { status: 403 });
  }

  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);

  const orgs = db
    .prepare(
      `SELECT o.*,
        (SELECT COUNT(*) FROM users u WHERE u.org_id = o.id) as mailbox_count,
        (SELECT COALESCE(SUM(u.storage_used_bytes), 0) FROM users u WHERE u.org_id = o.id) as storage_used_bytes,
        (SELECT COUNT(*) FROM domains d WHERE d.org_id = o.id) as domain_count,
        (SELECT COALESCE(SUM(osl.count), 0) FROM outbound_send_log osl JOIN users u ON u.id = osl.user_id WHERE u.org_id = o.id AND osl.sent_date = ?) as sends_today
       FROM organisations o
       ORDER BY o.created_at DESC`
    )
    .all(today);

  return NextResponse.json({ orgs });
}

const patchSchema = z.object({
  orgId: z.string().min(1),
  planId: z.enum(["free", "solo", "team", "business", "scale", "enterprise"]).optional(),
  billingStatus: z.enum(["trialing", "active", "past_due"]).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

export async function PATCH(req: NextRequest) {
  if (isCommunityEdition()) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const check = isSuperAdminAllowed(req, user);
  if (!check.ok) {
    return NextResponse.json({ error: check.reason }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const db = getDb();
  if (parsed.data.planId) {
    const plan = ZINQ_PLANS[parsed.data.planId as PlanId];
    db.prepare(
      `UPDATE organisations
       SET plan_id = ?, pooled_quota_bytes = ?, max_mailboxes = ?, max_domains = ?
       WHERE id = ?`
    ).run(
      plan.id,
      plan.pooledStorageBytes,
      plan.maxMailboxes,
      plan.maxDomains,
      parsed.data.orgId
    );
  }
  if (parsed.data.billingStatus) {
    db.prepare("UPDATE organisations SET billing_status = ? WHERE id = ?").run(
      parsed.data.billingStatus,
      parsed.data.orgId
    );
  }
  if (parsed.data.status) {
    db.prepare("UPDATE organisations SET status = ? WHERE id = ?").run(
      parsed.data.status,
      parsed.data.orgId
    );
  }

  recordEeAuditIfActive(user.org_id || "org-default", {
    actorId: user.id,
    actorEmail: user.email,
    action: "superadmin.org_updated",
    target: parsed.data.orgId,
    metadata: parsed.data,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
