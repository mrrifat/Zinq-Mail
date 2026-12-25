import { NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { canManageBilling } from "@/lib/roles";
import { getDb } from "@/lib/db";
import { getOrgBillingAccess } from "@/lib/cloud/billing-access";
import { getCreemProductId } from "@/lib/cloud/creem";
import {
  canBuyStorage,
  extraStorageBytes,
  getStorageAddon,
  getStorageProductId,
  STORAGE_BLOCK_BYTES,
  STORAGE_BLOCK_PRICE_USD,
  STORAGE_MAX_BLOCKS,
} from "@/lib/cloud/storage-addon";
import { planTooSmallReason } from "@/lib/cloud/storage-limits";
import { getOrgUsageSummary, oneTimeYearPriceUsd, ZINQ_PLANS, type PlanId } from "@/lib/cloud/plans";
import { getErrorT } from "@/lib/i18n-errors";

const SELLABLE: PlanId[] = ["solo", "team", "business", "scale"];

/** Billing overview for the admin console. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const orgId = user.org_id || "org-default";
  const db = getDb();
  const access = getOrgBillingAccess(db, orgId);
  if (!isAdminRole(user.role)) {
    // Members only need to know whether sending is blocked.
    return NextResponse.json({ access: { state: access.state, canSend: access.canSend, message: access.message } });
  }

  const usage = getOrgUsageSummary(db, orgId);
  const org = db
    .prepare("SELECT creem_customer_id, creem_subscription_id FROM organisations WHERE id = ?")
    .get(orgId) as { creem_customer_id: string | null; creem_subscription_id: string | null } | undefined;

  const extraStorage = extraStorageBytes(db, orgId);
  return NextResponse.json({
    access,
    currentPlan: usage?.plan.id || null,
    usage: usage
      ? {
          mailboxCount: usage.mailboxCount,
          maxMailboxes: usage.maxMailboxes,
          domainCount: usage.domainCount,
          maxDomains: usage.maxDomains,
          pooledUsedBytes: usage.pooledUsedBytes,
          pooledQuotaBytes: usage.pooledQuotaBytes,
        }
      : null,
    hasSubscription: Boolean(org?.creem_subscription_id),
    canManageBilling: Boolean(org?.creem_customer_id && process.env.CREEM_API_KEY) && canManageBilling(user.role),
    isOwner: canManageBilling(user.role),
    checkoutReady: Boolean(process.env.CREEM_API_KEY),
    storageAddon: {
      available: Boolean(getStorageProductId() && process.env.CREEM_API_KEY) && canBuyStorage(db, orgId),
      current: getStorageAddon(db, orgId),
      blockGb: STORAGE_BLOCK_BYTES / 1024 ** 3,
      blockPriceUsd: STORAGE_BLOCK_PRICE_USD,
      maxBlocks: STORAGE_MAX_BLOCKS,
    },
    plans: SELLABLE.map((id) => ({
      id,
      name: ZINQ_PLANS[id].name,
      maxMailboxes: ZINQ_PLANS[id].maxMailboxes,
      maxDomains: ZINQ_PLANS[id].maxDomains,
      pooledStorageBytes: ZINQ_PLANS[id].pooledStorageBytes,
      yearlyPriceUsd: ZINQ_PLANS[id].yearlyPriceUsd,
      monthlyPriceUsd: ZINQ_PLANS[id].monthlyPriceUsd,
      oneTimeYearPriceUsd: oneTimeYearPriceUsd(id),
      tooSmall: usage ? planTooSmallReason(usage, ZINQ_PLANS[id], extraStorage) : null,
      available: {
        yearly: Boolean(getCreemProductId(id, "yearly")),
        monthly: Boolean(getCreemProductId(id, "monthly")),
        once: Boolean(getCreemProductId(id, "once")),
      },
    })),
  });
}
