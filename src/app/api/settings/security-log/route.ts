import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listUserSecurityEvents } from "@/lib/security/events";
import { getOrgSecurityPolicy } from "@/lib/security/org-policy";
import { getErrorT } from "@/lib/i18n-errors";

/** The signed-in user's own security log, plus their org's policy so the UI can explain rules. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const policy = getOrgSecurityPolicy(db, user.org_id);
  return NextResponse.json({
    events: listUserSecurityEvents(db, user.id, 100),
    orgRequires2fa: policy.require2fa,
  });
}
