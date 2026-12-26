import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { listOrgActivity } from "@/lib/superadmin/org-activity";

export const dynamic = "force-dynamic";

/** Latest changes to one organisation, by staff and by its own admins. Platform owners only, like the full audit. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "staff:manage");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const orgId = req.nextUrl.searchParams.get("orgId") || "";
  if (!orgId) return NextResponse.json({ error: "orgId is required" }, { status: 400 });
  return NextResponse.json({ entries: listOrgActivity(getDb(), orgId) });
}
