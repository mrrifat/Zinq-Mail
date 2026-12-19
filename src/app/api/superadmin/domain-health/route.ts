import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { checkBlocklists, checkDomainHealth } from "@/lib/superadmin/domain-health";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Live DNS and blocklist checks. ?part=domains (default) or ?part=blocklists. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ops:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  const checkedAt = new Date().toISOString();
  if (req.nextUrl.searchParams.get("part") === "blocklists") {
    return NextResponse.json({ checkedAt, rows: await checkBlocklists(db) });
  }
  return NextResponse.json({ checkedAt, rows: await checkDomainHealth(db) });
}
