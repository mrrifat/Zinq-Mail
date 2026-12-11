import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { listPendingRewards } from "@/lib/cloud/referrals";

export const dynamic = "force-dynamic";

/** Free months earned by referrers that are still waiting to be added (read-only). */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "billing:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  return NextResponse.json({ pending: listPendingRewards(getDb()) });
}
