import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { listSuppressions, removeSuppression } from "@/lib/mail/suppression";
import { removeMailgunSuppression } from "@/lib/mail/mailgun-domains";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { getErrorT } from "@/lib/i18n-errors";

/** Blocked recipients for the caller's own sending domains only. */
function orgDomains(orgId: string): string[] {
  const rows = getDb()
    .prepare("SELECT name FROM domains WHERE org_id = ?")
    .all(orgId) as Array<{ name: string }>;
  return rows.map((r) => r.name.toLowerCase());
}

async function adminOrNull() {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) return { error: NextResponse.json({ error: tErr("unauthorized") }, { status: 401 }) };
  if (!isAdminRole(actor.role)) return { error: NextResponse.json({ error: tErr("forbidden") }, { status: 403 }) };
  return { actor };
}

export async function GET() {
  const { actor, error } = await adminOrNull();
  if (!actor) return error;
  const items = listSuppressions(getDb(), orgDomains(actor.org_id || "org-default"));
  return NextResponse.json({ items });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const { actor, error } = await adminOrNull();
  if (!actor) return error;
  const body = (await req.json().catch(() => null)) as { email?: string } | null;
  const email = (body?.email || "").trim().toLowerCase();
  if (!email || !email.includes("@") || email.length > 320) {
    return NextResponse.json({ error: tErr("enterAnEmailAddress") }, { status: 400 });
  }
  const orgId = actor.org_id || "org-default";
  const db = getDb();
  const domains = orgDomains(orgId);
  const own = listSuppressions(db, domains, 1000).filter((e) => e.email === email);
  const removed = removeSuppression(db, email, domains);
  if (!removed) {
    return NextResponse.json({ error: tErr("thatAddressIsnTBlocked") }, { status: 404 });
  }
  for (const d of new Set(own.map((e) => e.senderDomain))) {
    await removeMailgunSuppression(d, email);
  }
  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "suppression.removed",
    target: email,
    ip: getClientIp(req.headers),
  });
  return NextResponse.json({ ok: true });
}
