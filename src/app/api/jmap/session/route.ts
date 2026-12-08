import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import { buildJmapSession } from "@/lib/mail/jmap";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const gate = canUseCloudFeature(db, user, "jmap_sync");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, upgradeRequired: true },
      { status: 403 }
    );
  }

  const origin = req.nextUrl.origin;
  return NextResponse.json(
    buildJmapSession(origin, {
      id: user.id,
      email: user.email,
      name: user.name,
    })
  );
}
