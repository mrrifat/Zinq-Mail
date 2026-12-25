import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { deleteQuarantinedMessage } from "@/lib/mail/quarantine";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { getErrorT } from "@/lib/i18n-errors";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const orgId = actor.org_id || "org-default";
  const db = getDb();
  const ok = await deleteQuarantinedMessage(db, { id, orgId });
  if (!ok) {
    return NextResponse.json({ error: tErr("quarantinedMessageNotFound") }, { status: 404 });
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
