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

  const allowSignup =
    userCount === 0 || process.env.ZINQ_ALLOW_SIGNUP === "true";

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({
      user: null,
      hasUsers: userCount > 0,
      domains,
      allowSignup,
    });
  }

  const labels = db
    .prepare(
      "SELECT id, name, color FROM labels WHERE user_id = ? ORDER BY name ASC"
    )
    .all(user.id);

  const sharedInboxes = db
    .prepare(
      `SELECT a.id, a.address
       FROM shared_inbox_members sim
       JOIN aliases a ON a.id = sim.alias_id
       WHERE sim.user_id = ? AND a.type = 'shared'
       ORDER BY a.address ASC`
    )
    .all(user.id);

  return NextResponse.json({
    user,
    hasUsers: true,
    domains,
    labels,
    sharedInboxes,
    allowSignup,
  });
}
