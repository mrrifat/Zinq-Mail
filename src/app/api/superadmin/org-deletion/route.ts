import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import {
  canDeleteOrg,
  cancelOrgDeletion,
  ensureOrgDeletionTable,
  orgNameMatches,
} from "@/lib/account/org-deletion";
import { requestOrgDeletion } from "@/lib/account/org-deletion-request";

export const dynamic = "force-dynamic";

/** Scheduled and recent organisation deletions. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  ensureOrgDeletionTable(db);
  const rows = db
    .prepare(
      `SELECT id, org_id, org_name, status, requested_by, requested_kind, reason, requested_at, purge_after, completed_at
       FROM org_deletions ORDER BY requested_at DESC LIMIT 100`
    )
    .all();
  return NextResponse.json({ deletions: rows });
}

const schema = z.object({
  orgId: z.string().min(1),
  confirmName: z.string().min(1),
  reason: z.string().trim().min(5).max(500),
});

/** Only platform owners may delete an organisation. */
export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  if (actor.staffRole !== "owner") {
    return NextResponse.json({ error: "Only platform owners can delete an organisation" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Type the organisation name and a reason." }, { status: 400 });
  const db = getDb();
  if (!canDeleteOrg(parsed.data.orgId)) return NextResponse.json({ error: "This organisation can't be deleted" }, { status: 403 });
  if (!orgNameMatches(db, parsed.data.orgId, parsed.data.confirmName)) {
    return NextResponse.json({ error: "The name doesn't match." }, { status: 400 });
  }
  const result = await requestOrgDeletion(db, parsed.data.orgId, {
    email: actor.user.email,
    kind: "staff",
    reason: parsed.data.reason,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  recordPlatformAudit(req, actor, "org.delete_scheduled", parsed.data.orgId, {
    reason: parsed.data.reason,
    purgeAfter: result.row.purge_after,
  });
  return NextResponse.json({ ok: true, purgeAfter: result.row.purge_after, emailed: result.emailed });
}

const cancelSchema = z.object({ orgId: z.string().min(1), reason: z.string().trim().min(5).max(500) });

export async function DELETE(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  if (actor.staffRole !== "owner") {
    return NextResponse.json({ error: "Only platform owners can do this" }, { status: 403 });
  }
  const parsed = cancelSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Give a reason." }, { status: 400 });
  const row = cancelOrgDeletion(getDb(), parsed.data.orgId, parsed.data.reason);
  if (!row) return NextResponse.json({ error: "Nothing to cancel" }, { status: 404 });
  recordPlatformAudit(req, actor, "org.delete_cancelled", parsed.data.orgId, { reason: parsed.data.reason });
  return NextResponse.json({ ok: true });
}
