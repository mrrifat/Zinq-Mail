import type { DatabaseSync } from "node:sqlite";
import { creemPost, getCreemApiBase } from "./creem";
import { ensureBillingTables } from "./billing-access";
import { finishRefund, reserveMonthsForRefund } from "./referrals";
import { getOrgContact } from "./signup-verify";
import { sendSystemEmail } from "../mail/system-email";

/**
 * Free referral months for teams on a Creem subscription. Creem can't pause or
 * discount a running subscription, but it can refund a payment in full
 * (POST /v1/refunds). So when a team renews and has earned free months, the
 * renewal is refunded automatically: one month for a monthly payment, twelve
 * for a yearly one. A failed refund leaves the months waiting for the next
 * renewal.
 */

type Obj = Record<string, unknown> & {
  id?: string;
  object?: string;
  last_transaction_id?: string;
  last_transaction?: { id?: string } | string | null;
  transaction?: { id?: string } | string | null;
  subscription?: { id?: string } | string | null;
};

function idOf(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object" && typeof (v as { id?: unknown }).id === "string") return (v as { id: string }).id;
  return "";
}

function transactionFrom(obj: Obj): string {
  return obj.last_transaction_id || idOf(obj.last_transaction) || idOf(obj.transaction) || "";
}

async function lookUpTransaction(subscriptionId: string): Promise<string> {
  const apiKey = process.env.CREEM_API_KEY?.trim();
  if (!apiKey || !subscriptionId) return "";
  try {
    const res = await fetch(`${getCreemApiBase()}/v1/subscriptions?subscription_id=${encodeURIComponent(subscriptionId)}`, {
      headers: { "x-api-key": apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return "";
    return transactionFrom((await res.json()) as Obj);
  } catch {
    return "";
  }
}

/** Called after a team's subscription.paid webhook. Never throws. */
export async function refundRenewalForReferrals(db: DatabaseSync, orgId: string, obj: Obj): Promise<"refunded" | "failed" | "none"> {
  try {
    ensureBillingTables(db);
    const bill = db.prepare("SELECT billing_cycle FROM org_billing WHERE org_id = ?").get(orgId) as
      | { billing_cycle: string | null }
      | undefined;
    const need = bill?.billing_cycle === "monthly" ? 1 : bill?.billing_cycle === "yearly" ? 12 : 0;
    if (!need) return "none";

    // Cheap check first, so most renewals never call Creem.
    const waiting = db
      .prepare(
        `SELECT COUNT(*) AS n FROM referral_rewards r JOIN users u ON u.id = r.referrer_user_id
          WHERE u.org_id = ? AND r.status = 'pending'`
      )
      .get(orgId) as { n: number | string } | undefined;
    if (Number(waiting?.n || 0) < need) return "none";

    const subscriptionId = (obj.object || "").toLowerCase() === "subscription" ? obj.id || "" : idOf(obj.subscription);
    const transactionId = transactionFrom(obj) || (await lookUpTransaction(subscriptionId));
    if (!transactionId) {
      console.error("[Zinq Referral] renewal refund: no transaction id for", orgId);
      return "failed";
    }
    const ids = reserveMonthsForRefund(db, orgId, transactionId, need);
    if (!ids) return "none";

    let ok = false;
    let detail = "";
    try {
      const r = await creemPost<{ status?: string }>("/v1/refunds", { transaction_id: transactionId });
      detail = r?.status || "";
      ok = !["failed", "canceled"].includes((r?.status || "").toLowerCase());
    } catch (err) {
      detail = err instanceof Error ? err.message : String(err);
    }
    finishRefund(db, ids, transactionId, ok, detail);
    if (!ok) {
      console.error("[Zinq Referral] renewal refund failed:", detail);
      return "failed";
    }

    const contact = getOrgContact(db, orgId);
    if (contact) {
      void sendSystemEmail({
        to: contact,
        subject: need === 1 ? "This month of Zinq Mail is free" : "This year of Zinq Mail is free",
        paragraphs: [
          need === 1
            ? "Thanks for referring a team to Zinq Mail. We've refunded today's monthly payment in full, so this month is free."
            : "Thanks for referring teams to Zinq Mail. You earned 12 free months, so we've refunded today's yearly payment in full.",
          "The refund goes back to the card you paid with and usually shows up within 5 to 10 days. Your plan keeps running as normal.",
        ],
      }).catch(() => false);
    }
    return "refunded";
  } catch (err) {
    console.error("[Zinq Referral] renewal refund error:", err);
    return "failed";
  }
}
