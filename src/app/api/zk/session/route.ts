import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { createZkSessionSecret, getZkSessionSecret, isZkEnabled } from "@/lib/crypto/zk";
import { getErrorT } from "@/lib/i18n-errors";

/**
 * The server's half of an unlocked zero-knowledge mailbox in this browser.
 * It only opens the copy kept in this browser, and ends with the sign-in.
 */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user?.sessionId) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  return NextResponse.json(
    { secret: getZkSessionSecret(getDb(), user.id, user.sessionId) },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user?.sessionId) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  if (!isZkEnabled(db, user.id)) {
    return NextResponse.json({ error: tErr("zeroKnowledgeEncryptionIsOff") }, { status: 409 });
  }
  return NextResponse.json(
    { secret: createZkSessionSecret(db, user.id, user.sessionId) },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
