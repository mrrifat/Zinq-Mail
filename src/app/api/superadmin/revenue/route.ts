import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { getRevenueSummary } from "@/lib/superadmin/revenue";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "billing:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  return NextResponse.json(getRevenueSummary(getDb()));
}
