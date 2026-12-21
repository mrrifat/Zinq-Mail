import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { STEP_LABEL, getOnboardingQueue, getSecurityOverview } from "@/lib/superadmin/insights";

export const dynamic = "force-dynamic";

/** ?part=onboarding: organisations stuck in setup. ?part=security: failed sign-ins and admins without 2FA. */
export async function GET(req: NextRequest) {
  const part = req.nextUrl.searchParams.get("part");
  if (part === "security") {
    const { actor, error, status } = await getPlatformActor(req, "abuse:read");
    if (!actor) return NextResponse.json({ error }, { status: status || 403 });
    const hours = Math.min(Math.max(Number(req.nextUrl.searchParams.get("hours")) || 24, 1), 24 * 7);
    return NextResponse.json(getSecurityOverview(getDb(), hours));
  }
  const { actor, error, status } = await getPlatformActor(req, "orgs:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  return NextResponse.json({ steps: STEP_LABEL, rows: getOnboardingQueue(getDb()) });
}
