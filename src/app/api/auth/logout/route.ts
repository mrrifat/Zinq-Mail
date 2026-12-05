import { NextResponse } from "next/server";
import { getSessionUser, revokeSession, SESSION_COOKIE } from "@/lib/auth";

export async function POST() {
  const user = await getSessionUser();
  if (user?.sessionId) {
    revokeSession(user.sessionId, user.id);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
