import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import {
  listCalendarShares,
  listSharedCalendarsForUser,
  revokeCalendarShare,
  shareCalendarWithMember,
} from "@/lib/dav/shared-calendars";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const gate = canUseCloudFeature(db, user, "shared_calendars");
  if (!gate.allowed) {
    return NextResponse.json({
      allowed: false,
      reason: gate.reason,
      myShares: [],
      sharedWithMe: [],
    });
  }

  return NextResponse.json({
    allowed: true,
    myShares: listCalendarShares(db, user.id),
    sharedWithMe: listSharedCalendarsForUser(db, user.id),
  });
}

const shareSchema = z.object({
  email: z.string().email("Enter a valid teammate email"),
  permission: z.enum(["read", "write"]).default("read"),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const gate = canUseCloudFeature(db, user, "shared_calendars");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, upgradeRequired: true },
      { status: 403 }
    );
  }

  const parsed = shareSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid share request" },
      { status: 400 }
    );
  }

  const res = shareCalendarWithMember(db, {
    ownerUserId: user.id,
    orgId: user.org_id,
    targetEmail: parsed.data.email,
    permission: parsed.data.permission,
  });

  if (!res.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    shareId: res.shareId,
    myShares: listCalendarShares(db, user.id),
  });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const gate = canUseCloudFeature(db, user, "shared_calendars");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, upgradeRequired: true },
      { status: 403 }
    );
  }

  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: tErr("missingShareId") }, { status: 400 });
  }

  revokeCalendarShare(db, user.id, id);
  return NextResponse.json({ ok: true });
}
