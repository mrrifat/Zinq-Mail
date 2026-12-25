import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  getSessionUser,
  revokeOtherSessions,
  revokeSession,
} from "@/lib/auth";
import { logUserEvent } from "@/lib/security/events";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const sessions = db
    .prepare(
      `SELECT id, user_agent, ip, created_at, last_seen_at
       FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY last_seen_at DESC`
    )
    .all(user.id) as Array<{
    id: string;
    user_agent: string;
    ip: string;
    created_at: string;
    last_seen_at: string;
  }>;

  return NextResponse.json({
    sessions: sessions.map((s) => ({
      ...s,
      isCurrent: s.id === user.sessionId,
    })),
  });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const others = searchParams.get("others") === "1";

  if (others && user.sessionId) {
    revokeOtherSessions(user.sessionId, user.id);
    logUserEvent(getDb(), user, "session.revoked", req.headers, "all other devices");
    return NextResponse.json({ ok: true });
  }

  if (id) {
    revokeSession(id, user.id);
    logUserEvent(getDb(), user, "session.revoked", req.headers);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json(
    { error: tErr("specifyOthers1OrIdSessionid") },
    { status: 400 }
  );
}
