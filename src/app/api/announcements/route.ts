import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { activeAnnouncementsFor } from "@/lib/superadmin/announcements";

export const dynamic = "force-dynamic";

/** Notices for the signed-in person's webmail banner. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ announcements: [] });
  const rows = activeAnnouncementsFor(getDb(), user.org_id);
  return NextResponse.json({
    announcements: rows.map((a) => ({ id: a.id, message: a.message, level: a.level, endsAt: a.ends_at })),
  });
}
