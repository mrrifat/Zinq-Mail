import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { listPendingRewards, markRewardApplied } from "@/lib/cloud/referrals";

export const dynamic = "force-dynamic";

/** Free months earned by referrers that we could not add on our own (Creem subscriptions, free users). */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "billing:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  return NextResponse.json({ pending: listPendingRewards(getDb()) });
}

const schema = z.object({ referredOrgId: z.string().min(1).max(128) });

/** Staff added the month by hand (refunded a month in Creem): mark it done. */
export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "billing:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Missing referredOrgId" }, { status: 400 });
  const ok = markRewardApplied(getDb(), parsed.data.referredOrgId);
  if (!ok) return NextResponse.json({ error: "No pending reward for that team" }, { status: 404 });
  recordPlatformAudit(req, actor, "referral.reward.applied", parsed.data.referredOrgId);
  return NextResponse.json({ ok: true });
}
