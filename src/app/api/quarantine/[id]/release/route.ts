import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { releaseQuarantinedMessage } from "@/lib/mail/quarantine";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const db = getDb();
  const res = await releaseQuarantinedMessage(db, { id, userId: user.id });
  if (!res.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  }
  return NextResponse.json({ ok: true, messageId: res.messageId });
}
