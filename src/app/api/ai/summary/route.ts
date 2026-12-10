import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { summarizeInbox } from "@/lib/ai/assistant";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await summarizeInbox(user.id, user);
  return NextResponse.json(result);
}
