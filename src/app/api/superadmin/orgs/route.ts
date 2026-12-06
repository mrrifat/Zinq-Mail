import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isCommunityEdition } from "@/lib/edition";
import { ZINQ_PLANS, type PlanId } from "@/lib/cloud/plans";

function isSuperAdmin(email: string, orgId: string, role: string): boolean {
  const configured = (process.env.ZINQ_SUPERADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (configured.length > 0) {
    return configured.includes(email.toLowerCase());
  }
  return orgId === "org-default" && role === "owner";
}

export async function GET() {
  if (isCommunityEdition()) {
    return NextResponse.json(
      { error: "Super-admin is only available in Cloud/Free editions" },
      { status: 403 }
    );
  }
  const user = await getSessionUser();
  if (!user || !isSuperAdmin(user.email, user.org_id, user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
  if (!user || !isSuperAdmin(user.email, user.org_id, user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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

  return NextResponse.json({ ok: true });
}
