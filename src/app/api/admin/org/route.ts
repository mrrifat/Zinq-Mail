import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getOrgUsageSummary } from "@/lib/cloud/plans";
import { mailboxLimitError } from "@/lib/cloud/storage-limits";
import { getZinqEdition } from "@/lib/edition";
import { getOrgBillingAccess } from "@/lib/cloud/billing-access";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const org = db
    .prepare(
      "SELECT id, name, slug, default_quota_bytes, plan_id, billing_status, trial_ends_at, pooled_quota_bytes, max_mailboxes, created_at FROM organisations WHERE id = ?"
    )
    .get(orgId);

  const stats = db
    .prepare(
      `SELECT COUNT(*) as "userCount",
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as "activeCount",
              SUM(storage_used_bytes) as "totalStorageBytes"
       FROM users WHERE org_id = ?`
    )
    .get(orgId) as {
    userCount: number;
    activeCount: number;
    totalStorageBytes: number;
  };

  const appPasswordsRow = db
    .prepare(
      `SELECT COUNT(*) as count
       FROM app_passwords ap
       JOIN users u ON u.id = ap.user_id
       WHERE u.org_id = ?`
    )
    .get(orgId) as { count: number } | undefined;

  return NextResponse.json({
    edition: getZinqEdition(),
    org,
    stats: {
      ...stats,
      appPasswordsCount: Number(appPasswordsRow?.count || 0),
    },
    usage: getOrgUsageSummary(db, orgId),
    billing:
      getZinqEdition() === "cloud"
        ? (({ state, trialDaysLeft, message }) => ({ state, trialDaysLeft, message }))(getOrgBillingAccess(db, orgId))
        : null,
  });
}

const patchOrgSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  defaultQuotaMb: z.number().min(50).max(1_000_000).optional(),
  /** Also set every existing mailbox in this organisation to the new size. */
  applyToExisting: z.boolean().optional(),
});

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchOrgSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidOrgSettings") }, { status: 400 });
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";

  if (parsed.data.defaultQuotaMb !== undefined) {
    const tooBig = mailboxLimitError(db, orgId, Math.round(parsed.data.defaultQuotaMb * 1024 * 1024));
    if (tooBig) return NextResponse.json({ error: tooBig }, { status: 400 });
  }

  if (parsed.data.name) {
    db.prepare("UPDATE organisations SET name = ? WHERE id = ?").run(
      parsed.data.name.trim(),
      orgId
    );
  }
  if (parsed.data.defaultQuotaMb !== undefined) {
    db.prepare(
      "UPDATE organisations SET default_quota_bytes = ? WHERE id = ?"
    ).run(Math.round(parsed.data.defaultQuotaMb * 1024 * 1024), orgId);
    if (parsed.data.applyToExisting) {
      db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE org_id = ?").run(
        Math.round(parsed.data.defaultQuotaMb * 1024 * 1024),
        orgId
      );
    }
  }

  auditAdminAction(db, actor, req.headers, "org.settings_updated", orgId, parsed.data);

  const org = db
    .prepare("SELECT id, name, slug, default_quota_bytes FROM organisations WHERE id = ?")
    .get(orgId);

  return NextResponse.json({ org });
}
