import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { getUserDetail, searchUsers } from "@/lib/superadmin/user-lookup";

export const dynamic = "force-dynamic";

/** ?q= searches people and pending invites; ?id= returns one person's details. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const user = getUserDetail(db, id);
    if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ user });
  }
  const q = req.nextUrl.searchParams.get("q") || "";
  return NextResponse.json({ results: searchUsers(db, q) });
}
