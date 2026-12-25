import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { deleteContactGroup, saveContactGroup } from "@/lib/contact-groups";
import { getErrorT } from "@/lib/i18n-errors";

const groupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  emails: z.array(z.string().max(254)).max(500),
});

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const { id } = await context.params;
  const parsed = groupSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("giveTheGroupAName") }, { status: 400 });
  const group = saveContactGroup(getDb(), user.id, { id, ...parsed.data });
  if (!group) return NextResponse.json({ error: tErr("groupNotFound") }, { status: 404 });
  return NextResponse.json({ group });
}

export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const { id } = await context.params;
  if (!deleteContactGroup(getDb(), user.id, id)) {
    return NextResponse.json({ error: tErr("groupNotFound") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
