import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  canRequestAddress,
  cancelAddressRequest,
  createAddressRequest,
  listOrgDomains,
  listRequestsForUser,
} from "@/lib/mail/address-requests";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** The signed-in person's own address requests, and the domains they may ask on. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const orgId = user.org_id || "org-default";
  if (!canRequestAddress(orgId)) return NextResponse.json({ canRequest: false, domains: [], requests: [] });
  const db = getDb();
  return NextResponse.json({
    canRequest: true,
    domains: listOrgDomains(db, orgId),
    requests: listRequestsForUser(db, user.id),
  });
}

const schema = z.object({
  localPart: z.string().trim().min(1).max(64),
  domainId: z.string().min(1),
  reason: z.string().max(300).optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const result = createAddressRequest(
    getDb(),
    { id: user.id, email: user.email, org_id: user.org_id || "org-default" },
    parsed.data
  );
  if (!result.ok) return NextResponse.json({ error: translateErrorText(tErr, result.error) }, { status: result.status });
  return NextResponse.json({ ok: true, request: result.value });
}

/** Withdraw one of your own requests that is still waiting. */
export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const ok = cancelAddressRequest(getDb(), user.id, req.nextUrl.searchParams.get("id") || "");
  if (!ok) return NextResponse.json({ error: tErr("requestNotFound") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
