import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { listContactGroups, saveContactGroup } from "@/lib/contact-groups";
import { getErrorT } from "@/lib/i18n-errors";

const groupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  emails: z.array(z.string().max(254)).max(500),
});

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  return NextResponse.json({ groups: listContactGroups(getDb(), user.id) });
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = groupSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("giveTheGroupAName") }, { status: 400 });
  const group = saveContactGroup(getDb(), user.id, parsed.data);
  if (!group) return NextResponse.json({ error: tErr("couldNotSaveTheGroup") }, { status: 400 });
  return NextResponse.json({ group });
}
