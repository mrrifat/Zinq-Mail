import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { decideAddressRequest, listRequestsForOrg } from "@/lib/mail/address-requests";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) return { error: NextResponse.json({ error: tErr("unauthorized") }, { status: 401 }) };
  const orgId = actor.org_id || "org-default";
  // Nobody in the shared Zinq Free space is an admin, whatever their row says.
  if (!isAdminRole(actor.role) || orgId === FREE_ORG_ID) {
    return { error: NextResponse.json({ error: tErr("forbidden") }, { status: 403 }) };
  }
  return { actor, orgId };
}

/** Address requests from people in the caller's organisation. */
export async function GET() {
  const { actor, orgId, error } = await requireAdmin();
  if (!actor) return error;
  return NextResponse.json({ requests: listRequestsForOrg(getDb(), orgId) });
}

const schema = z.object({ id: z.string().min(1), action: z.enum(["approve", "decline"]) });

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const { actor, orgId, error } = await requireAdmin();
  if (!actor) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });

  const db = getDb();
  const result = decideAddressRequest(db, { email: actor.email, org_id: orgId }, parsed.data.id, parsed.data.action === "approve");
  if (!result.ok) return NextResponse.json({ error: translateErrorText(tErr, result.error) }, { status: result.status });

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: parsed.data.action === "approve" ? "address.request_approved" : "address.request_declined",
    target: result.value.address,
    metadata: { requestedBy: result.value.user_email },
    ip: getClientIp(req.headers),
  });
  return NextResponse.json({ ok: true, request: result.value });
}
