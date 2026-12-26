import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  getUserAvatar,
  setUserAvatar,
  validateImageDataUrl,
} from "@/lib/branding";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const db = getDb();
  return NextResponse.json({ avatarDataUrl: getUserAvatar(db, user.id) });
}

const patchAvatarSchema = z.object({
  avatarDataUrl: z.string(),
});

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchAvatarSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidAvatarPayload") }, { status: 400 });
  }

  const check = validateImageDataUrl(parsed.data.avatarDataUrl, false);
  if (!check.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, check.error) }, { status: 400 });
  }

  const db = getDb();
  const avatarDataUrl = setUserAvatar(db, user.id, check.value);
  return NextResponse.json({ avatarDataUrl });
}
