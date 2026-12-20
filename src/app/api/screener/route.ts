import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { decideScreenerSender } from "@/lib/mail/screener";

const bodySchema = z.object({
  sender: z.string().trim().min(3).max(254).email(),
  decision: z.enum(["allow", "block"]),
});

// Yes or no for a first-time sender waiting in the Screener.
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const result = decideScreenerSender(getDb(), user.id, parsed.data.sender, parsed.data.decision);
  return NextResponse.json({ ok: true, moved: result.moved });
}
