import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ZINQ_PLANS, type PlanId } from "@/lib/cloud/plans";
import { extraStorageBytes } from "@/lib/cloud/storage-addon";
import { setSharedStorage } from "@/lib/cloud/storage-limits";
import { getClientIp } from "@/lib/rate-limit";
import { recordEeAuditIfActive } from "@/lib/ee-guard";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:read");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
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
  const { actor, error, status } = await getPlatformActor(req, "orgs:write");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }
  const user = actor.user;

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
       SET plan_id = ?, max_mailboxes = ?, max_domains = ?
       WHERE id = ?`
    ).run(
      plan.id,
      plan.maxMailboxes,
      plan.maxDomains,
      parsed.data.orgId
    );
    setSharedStorage(db, parsed.data.orgId, plan.pooledStorageBytes + extraStorageBytes(db, parsed.data.orgId));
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

  recordPlatformAudit(req, actor, "org.updated", parsed.data.orgId, parsed.data);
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
