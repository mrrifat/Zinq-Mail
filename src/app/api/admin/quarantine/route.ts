import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { listOrgQuarantine } from "@/lib/mail/quarantine";

export async function GET() {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const items = listOrgQuarantine(db, orgId);
  return NextResponse.json({ items });
}
