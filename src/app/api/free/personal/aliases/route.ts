import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { addPersonalAlias } from "@/lib/free/personal";
import { checkRateLimit } from "@/lib/rate-limit";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

const schema = z.object({ name: z.string().trim().min(1).max(64), domain: z.string().trim().toLowerCase() });

/** Zinq Personal: add one of up to 5 extra addresses on zinqmail.app / zinq.im. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  if (!checkRateLimit(`personal-alias:${user.id}`, 10, 60_000).allowed) {
    return NextResponse.json({ error: tErr("pleaseWaitAMinute") }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("enterANameAndPickA") }, { status: 400 });
  const res = addPersonalAlias(getDb(), user, parsed.data.name, parsed.data.domain);
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  return NextResponse.json({ ok: true, address: res.address }, { status: 201 });
}
