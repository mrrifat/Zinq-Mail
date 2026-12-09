import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { deleteQuarantinedMessage } from "@/lib/mail/quarantine";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const orgId = actor.org_id || "org-default";
  const db = getDb();
  const ok = await deleteQuarantinedMessage(db, { id, orgId });
  if (!ok) {
    return NextResponse.json({ error: "Quarantined message not found" }, { status: 404 });
  }

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "quarantine.deleted",
    target: id,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
