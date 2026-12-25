import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { PILES, setPile } from "@/lib/mail/piles";
import { getErrorT } from "@/lib/i18n-errors";

const bodySchema = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1).max(500),
  pile: z.enum(PILES).nullable(),
});

// Put messages into "Reply later" / "Set aside", or take them out (pile: null).
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  }
  const changed = setPile(getDb(), user.id, parsed.data.ids, parsed.data.pile);
  return NextResponse.json({ ok: true, changed });
}
