import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { logSecurityEvent } from "@/lib/security/events";
import { requestMeta } from "@/lib/security/login-flow";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  grantDelegation,
  listGrantedBy,
  listSharedWith,
  removeDelegation,
  type DelegationView,
} from "@/lib/mail/delegation";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** My mailbox delegations: who can open my mailbox, and whose I can open. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  return NextResponse.json({
    available: Boolean(user.org_id) && user.org_id !== FREE_ORG_ID,
    granted: listGrantedBy(db, user.id),
    sharedWithMe: listSharedWith(db, user.id),
  });
}

const grantSchema = z.object({
  email: z.string().email(),
  access: z.enum(["read", "send"]),
});

function logBoth(req: NextRequest, orgId: string, d: DelegationView, type: "delegation.granted" | "delegation.removed", by: string) {
  const db = getDb();
  const meta = requestMeta(req);
  const detail = `${d.delegate.email} ${type === "delegation.granted" ? (d.access === "send" ? "can read and send as" : "can read") : "no longer has access to"} ${d.owner.email} (by ${by})`;
  logSecurityEvent(db, { orgId, userId: d.owner.id, actorEmail: by, type, ...meta, detail });
  logSecurityEvent(db, { orgId, userId: d.delegate.id, actorEmail: by, type, ...meta, detail });
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const rl = checkRateLimit(`delegation:${user.id}`, 20, 10 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: tErr("tooManyChangesTryAgainLater") }, { status: 429 });
  const parsed = grantSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("enterAnEmailAddressAndAn") }, { status: 400 });
  const db = getDb();
  const res = grantDelegation(db, user, parsed.data.email, parsed.data.access);
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  logBoth(req, user.org_id, res.delegation, "delegation.granted", user.email);
  return NextResponse.json({ ok: true, delegation: res.delegation });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const db = getDb();
  const removed = removeDelegation(db, id, { userId: user.id });
  if (!removed) return NextResponse.json({ error: tErr("notFound") }, { status: 404 });
  logBoth(req, user.org_id, removed, "delegation.removed", user.email);
  return NextResponse.json({ ok: true });
}
