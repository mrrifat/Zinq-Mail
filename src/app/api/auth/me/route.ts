import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export async function GET() {
  const db = getDb();
  const domains = db
    .prepare("SELECT id, name, verified FROM domains ORDER BY created_at ASC")
    .all() as { id: string; name: string; verified: number }[];

  const userCount = (
    db.prepare("SELECT COUNT(*) as count FROM users").get() as { count: number }
  ).count;

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({
      user: null,
      hasUsers: userCount > 0,
      domains,
      allowSignup: process.env.ENVELO_ALLOW_SIGNUP !== "false",
    });
  }

  const labels = db
    .prepare(
      "SELECT id, name, color FROM labels WHERE user_id = ? ORDER BY name ASC"
    )
    .all(user.id);

  return NextResponse.json({
    user,
    hasUsers: true,
    domains,
    labels,
    allowSignup: process.env.ENVELO_ALLOW_SIGNUP !== "false",
  });
}
