import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { deleteQuarantinedMessage } from "@/lib/mail/quarantine";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const db = getDb();
  const ok = await deleteQuarantinedMessage(db, { id, userId: user.id });
  if (!ok) {
    return NextResponse.json({ error: "Quarantined message not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
