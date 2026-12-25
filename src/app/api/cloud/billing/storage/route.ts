import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { canManageBilling } from "@/lib/roles";
import { getDb } from "@/lib/db";
import { getOrgContact } from "@/lib/cloud/signup-verify";
import {
  cancelStorageAtPeriodEnd,
  canBuyStorage,
  changeStorageBlocks,
  createStorageCheckout,
  getStorageAddon,
  STORAGE_MAX_BLOCKS,
} from "@/lib/cloud/storage-addon";
import { getErrorT } from "@/lib/i18n-errors";

const schema = z.object({ blocks: z.number().int().min(0).max(STORAGE_MAX_BLOCKS) });

/** Sets how many 100 GB blocks the team pays for. 0 stops the renewal. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !canManageBilling(user.role)) {
    return NextResponse.json({ error: tErr("onlyAnOwnerCanChangeStorage") }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("chooseHowMuchStorageToAdd") }, { status: 400 });
  }
  const { blocks } = parsed.data;
  const orgId = user.org_id || "org-default";
  const db = getDb();
  const addon = getStorageAddon(db, orgId);

  try {
    if (blocks === 0) {
      if (!addon) return NextResponse.json({ error: tErr("youHaveNoExtraStorage") }, { status: 400 });
      if (!addon.cancelAtPeriodEnd) {
        await cancelStorageAtPeriodEnd(db, addon);
        auditAdminAction(db, user, req.headers, "billing.storage_cancelled", `${addon.blocks * 100} GB`);
      }
      return NextResponse.json({ canceled: true });
    }
    if (!canBuyStorage(db, orgId)) {
      return NextResponse.json({ error: tErr("extraStorageNeedsAnActiveSolo") }, { status: 400 });
    }
    if (addon) {
      if (addon.cancelAtPeriodEnd) {
        return NextResponse.json(
          { error: tErr("yourExtraStorageIsSetTo") },
          { status: 400 }
        );
      }
      if (addon.status !== "active") {
        return NextResponse.json({ error: tErr("theLastStoragePaymentFailedUpdate") }, { status: 400 });
      }
      if (addon.blocks !== blocks) {
        await changeStorageBlocks(db, orgId, addon, blocks);
        auditAdminAction(db, user, req.headers, "billing.storage_changed", `${blocks * 100} GB`);
      }
      return NextResponse.json({ changed: true });
    }
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    const checkoutUrl = await createStorageCheckout({
      orgId,
      blocks,
      customerEmail: getOrgContact(db, orgId) || user.email,
      successUrl: `${baseUrl}/admin?billing=storage-success`,
    });
    return NextResponse.json({ checkoutUrl });
  } catch (err) {
    console.error("[Zinq Billing] storage change failed:", err);
    return NextResponse.json({ error: tErr("couldNotChangeYourStorageTry") }, { status: 502 });
  }
}
