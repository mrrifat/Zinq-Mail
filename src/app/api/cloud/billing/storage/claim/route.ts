import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { canManageBilling } from "@/lib/roles";
import { getDb } from "@/lib/db";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { checkRateLimit } from "@/lib/rate-limit";
import { canBuyStorage, claimStorage, getStorageAddon } from "@/lib/cloud/storage-addon";
import { getErrorT } from "@/lib/i18n-errors";

const schema = z.object({ token: z.string().min(10).max(200) });

/** A signed-in owner adds storage bought through a direct Creem link to their team. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("signInFirst") }, { status: 401 });
  const orgId = user.org_id;
  if (!orgId || orgId === FREE_ORG_ID || !canManageBilling(user.role)) {
    return NextResponse.json({ error: tErr("onlyATeamOwnerCanAdd2") }, { status: 403 });
  }
  if (!checkRateLimit(`claim-storage:${user.id}`, 10, 60_000).allowed) {
    return NextResponse.json({ error: tErr("tooManyTriesWaitAMinute") }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidLink") }, { status: 400 });

  const db = getDb();
  if (!canBuyStorage(db, orgId)) {
    return NextResponse.json({ error: tErr("extraStorageNeedsAnActiveSolo") }, { status: 409 });
  }
  if (getStorageAddon(db, orgId)) {
    return NextResponse.json(
      { error: tErr("yourTeamAlreadyPaysForExtra") },
      { status: 409 }
    );
  }
  const addedGb = claimStorage(db, orgId, parsed.data.token);
  if (!addedGb) return NextResponse.json({ error: tErr("thisLinkHasAlreadyBeenUsed") }, { status: 404 });
  auditAdminAction(db, user, req.headers, "billing.storage_added", `${addedGb} GB`);
  return NextResponse.json({ ok: true, addedGb });
}
