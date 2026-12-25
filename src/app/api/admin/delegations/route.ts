import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security/events";
import { listOrgDelegations, removeDelegation } from "@/lib/mail/delegation";
import { getErrorT } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** Owners and admins see every mailbox delegation in their organisation. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  if (!isAdminRole(user.role)) return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  return NextResponse.json({ delegations: listOrgDelegations(getDb(), user.org_id || "org-default") });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  if (!isAdminRole(user.role)) return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  const orgId = user.org_id || "org-default";
  const id = new URL(req.url).searchParams.get("id") || "";
  const db = getDb();
  const removed = removeDelegation(db, id, { userId: user.id, asAdminOfOrg: orgId });
  if (!removed) return NextResponse.json({ error: tErr("notFound") }, { status: 404 });
  const detail = `${removed.delegate.email} no longer has access to ${removed.owner.email} (by admin ${user.email})`;
  for (const uid of [removed.owner.id, removed.delegate.id]) {
    logSecurityEvent(db, { orgId, userId: uid, actorEmail: user.email, type: "delegation.removed", detail });
  }
  recordAdminAudit(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "delegation.removed",
    target: removed.owner.email,
    metadata: { delegate: removed.delegate.email, access: removed.access },
    ip: getClientIp(req.headers),
  });
  return NextResponse.json({ ok: true });
}
