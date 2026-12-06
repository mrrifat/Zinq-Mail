import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { applyRulesToExistingMessages } from "@/lib/mail/rules-engine";

export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const updatedCount = applyRulesToExistingMessages(db, user.id);
  return NextResponse.json({ ok: true, updatedCount });
}
