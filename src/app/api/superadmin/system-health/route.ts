import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { runSystemHealth } from "@/lib/superadmin/system-health";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ops:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  return NextResponse.json({ checkedAt: new Date().toISOString(), checks: await runSystemHealth(getDb()) });
}
