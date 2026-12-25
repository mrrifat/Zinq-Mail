import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { applyRulesToExistingMessages } from "@/lib/mail/rules-engine";
import { getErrorT } from "@/lib/i18n-errors";

export async function POST() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const updatedCount = applyRulesToExistingMessages(db, user.id);
  return NextResponse.json({ ok: true, updatedCount });
}
