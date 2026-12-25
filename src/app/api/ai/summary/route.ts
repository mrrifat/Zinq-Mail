import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { summarizeInbox } from "@/lib/ai/assistant";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const result = await summarizeInbox(user.id, user);
  return NextResponse.json(result);
}
