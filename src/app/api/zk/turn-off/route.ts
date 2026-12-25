import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security/events";
import { checkZkPassword } from "@/lib/crypto/zk-password";
import { countSealedMessages, finishZkTurnOff, isZkEnabled, startZkTurnOff } from "@/lib/crypto/zk";
import { getErrorT } from "@/lib/i18n-errors";

/**
 * POST: start turning zero-knowledge mode off (password needed). New mail is
 * no longer sealed; the browser then opens and returns the sealed mail.
 * DELETE: finish once nothing sealed is left.
 */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = z.object({ password: z.string().min(1).max(256) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidInput") }, { status: 400 });
  const denied = await checkZkPassword(req, user.id, parsed.data.password);
  if (denied) return denied;
  const db = getDb();
  if (!isZkEnabled(db, user.id)) {
    return NextResponse.json({ error: tErr("zeroKnowledgeEncryptionIsAlreadyOff") }, { status: 409 });
  }
  startZkTurnOff(db, user.id);
  return NextResponse.json({ ok: true, remaining: countSealedMessages(db, user.id) });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const result = finishZkTurnOff(db, user.id);
  if (!result.ok) {
    return NextResponse.json(
      { error: tErr("someMailIsStillEncrypted"), remaining: result.remaining },
      { status: 409 }
    );
  }
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "zk.disabled",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
  });
  return NextResponse.json({ ok: true });
}
