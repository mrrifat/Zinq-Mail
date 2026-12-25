import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import {
  findNewsletters,
  unsubscribeAndCleanupSender,
} from "@/lib/ai/assistant";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const newsletters = findNewsletters(user.id);
  return NextResponse.json({ newsletters });
}

const cleanupSchema = z.object({
  fromEmail: z.string().email(),
  unsubscribeUrl: z.string().default(""),
  action: z.enum(["archive", "trash"]).default("trash"),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = cleanupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidCleanupRequest") }, { status: 400 });
  }

  const res = await unsubscribeAndCleanupSender(
    user.id,
    parsed.data.fromEmail,
    parsed.data.unsubscribeUrl,
    parsed.data.action
  );
  return NextResponse.json(res);
}
