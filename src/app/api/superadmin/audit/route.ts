import { NextRequest, NextResponse } from "next/server";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { listPlatformAudit } from "@/lib/platform-audit";

export const dynamic = "force-dynamic";

/** Recent platform console changes, newest first. Platform owners only. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "staff:manage");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }
  const limit = Number(new URL(req.url).searchParams.get("limit") || 200);
  return NextResponse.json({ entries: listPlatformAudit(Number.isFinite(limit) ? limit : 200) });
}
