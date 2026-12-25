"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, CreditCard, ExternalLink, Loader2 } from "lucide-react";
import { ExtraStorageCard, type StorageAddonInfo } from "@/components/ExtraStorageCard";
import { sendRequest } from "@/lib/client-request";
import { PAYMENT_CHECK_MS, PAYMENT_WAIT_MS, paidItemFromUrl, paymentHasArrived, type PaidItem } from "@/lib/cloud/payment-return";

type BillingT = ReturnType<typeof useTranslations<"billing">>;

interface PlanOption {
  id: "solo" | "team" | "business" | "scale";
  name: string;
  maxMailboxes: number;
  maxDomains: number;
  pooledStorageBytes: number;
  /** Why the team can't move to this plan, or null when it fits. */
  tooSmall?: string | null;
  yearlyPriceUsd: number;
  monthlyPriceUsd: number;
  oneTimeYearPriceUsd?: number;
  available: { yearly: boolean; monthly: boolean; once?: boolean };
}

/** What a plan adds besides size. Keep in step with BRANDING_PLANS and getEnterpriseStatus. */
const PLAN_EXTRA_KEYS: Partial<Record<PlanOption["id"], Array<Parameters<BillingT>[0]>>> = {
  business: ["extraBusiness1", "extraBusiness2", "extraBusiness3", "extraBusiness4"],
  scale: ["extraScale1", "extraScale2", "extraScale3", "extraScale4", "extraScale5"],
};

interface BillingInfo {
  access: {
    state: "exempt" | "trialing" | "trial_expired" | "active" | "past_due" | "canceled";
    canSend: boolean;
    trialDaysLeft: number | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    billingCycle: string | null;
    message: string | null;
  };
  currentPlan: string | null;
  usage: {
    mailboxCount: number;
    maxMailboxes: number;
    domainCount: number;
    maxDomains: number;
    pooledUsedBytes: number;
    pooledQuotaBytes: number;
  } | null;
  storageAddon?: StorageAddonInfo;
  hasSubscription: boolean;
  canManageBilling: boolean;
  /** Only owners may buy, change or cancel; admins see this page read-only. */
  isOwner?: boolean;
  checkoutReady: boolean;
  plans: PlanOption[];
}

function storage(bytes: number) {
  const gb = bytes / 1024 ** 3;
  return gb >= 1024 ? `${Math.round(gb / 1024)} TB` : `${Math.round(gb)} GB`;
}

const STATE_KEY: Record<BillingInfo["access"]["state"], Parameters<BillingT>[0]> = {
  exempt: "stateExempt",
  trialing: "stateTrialing",
  trial_expired: "stateTrialExpired",
  active: "stateActive",
  past_due: "statePastDue",
  canceled: "stateCanceled",
};

export function BillingPanel({
  onNotify,
  onPlanChanged,
}: {
  onNotify: (msg: string) => void;
  /** The rest of the console shows the plan too, so it reloads after a payment. */
  onPlanChanged?: () => void;
}) {
  const t = useTranslations("billing");
  const [info, setInfo] = useState<BillingInfo | null>(null);
  const [cycle, setCycle] = useState<"yearly" | "monthly" | "once">("yearly");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [paid, setPaid] = useState<PaidItem | null>(() =>
    typeof window === "undefined" ? null : paidItemFromUrl(window.location.search)
  );
  const [slow, setSlow] = useState(false);

  // The parent passes new functions on every render. Reading them from a ref
  // keeps the effects below from starting over each time a message shows.
  const callbacks = useRef({ onNotify, onPlanChanged });
  useEffect(() => {
    callbacks.current = { onNotify, onPlanChanged };
  });

  const load = useCallback(async () => {
    const res = await fetch("/api/cloud/billing", { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      setError(data?.error || t("couldNotLoadBilling"));
      return null;
    }
    setError("");
    setInfo(data);
    if (data.access?.billingCycle === "monthly" || data.access?.billingCycle === "once") setCycle(data.access.billingCycle);
    return data as BillingInfo;
  }, [t]);

  useEffect(() => {
    if (paid) return;
    const id = requestAnimationFrame(() => void load().catch(() => setError(t("couldNotLoadBilling"))));
    return () => cancelAnimationFrame(id);
  }, [load, paid, t]);

  // Back from Creem: their notice can reach us a little later than the buyer
  // does, so look again until the payment shows, then stop.
  useEffect(() => {
    if (!paid) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const startedAt = Date.now();
    const check = async () => {
      const data = await load().catch(() => null);
      if (stopped) return;
      if (data && paymentHasArrived(paid, data)) {
        // A reload or bookmark of this address must not announce the payment again.
        window.history.replaceState(window.history.state, "", `${window.location.pathname}?billing=open`);
        setPaid(null);
        setSlow(false);
        callbacks.current.onNotify(paid === "storage" ? t("paymentReceivedStorage") : t("paymentReceivedPlan"));
        callbacks.current.onPlanChanged?.();
        return;
      }
      const late = Date.now() - startedAt > PAYMENT_WAIT_MS;
      if (late) setSlow(true);
      timer = setTimeout(() => void check(), late ? PAYMENT_CHECK_MS * 10 : PAYMENT_CHECK_MS);
    };
    timer = setTimeout(() => void check(), 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [load, paid, t]);

  async function choose(planId: PlanOption["id"]) {
    setBusy(planId);
    setError("");
    try {
      const res = await sendRequest("/api/cloud/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, billing: cycle }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t("couldNotStartCheckout"));
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      onNotify(t("planChangedNotice"));
      setTimeout(() => void load(), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("somethingWentWrong"));
    } finally {
      setBusy("");
    }
  }

  async function openPortal() {
    setBusy("portal");
    setError("");
    try {
      const res = await sendRequest("/api/cloud/billing/portal", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || t("couldNotOpenPortal"));
      window.open(data.url, "_blank", "noopener");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("somethingWentWrong"));
    } finally {
      setBusy("");
    }
  }

  if (!info) {
    return (
      <div className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-6 text-sm text-[var(--env-muted)]">
        {error || t("loadingBilling")}
      </div>
    );
  }

  const { access } = info;
  const alert = access.state === "trial_expired" || access.state === "canceled" || access.state === "past_due";
  const cycleLabel = access.billingCycle === "yearly" ? t("cycleYearly") : access.billingCycle === "monthly" ? t("cycleMonthly") : access.billingCycle === "once" ? t("cycleOnce") : access.billingCycle;

  return (
    <div className="space-y-5">
      {paid && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5 text-sm">
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
          <div>
            <div className="font-semibold">{paid === "storage" ? t("addingExtraStorage") : t("switchingOnPlan")}</div>
            <p className="mt-1 text-[var(--env-muted)]">
              {slow ? t("paymentSlow") : t("waitingForPayment")}
            </p>
          </div>
        </div>
      )}
      <div
        className={`rounded-2xl border p-5 ${
          alert
            ? "border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30"
            : "border-[var(--env-card-border)] bg-[var(--env-card-bg)]"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[12px] font-medium text-[var(--env-muted)]">{t("currentPlan")}</div>
            <div className="mt-1 text-xl font-bold capitalize">
              {info.currentPlan || "—"}{" "}
              <span className="ml-1 rounded-full bg-[var(--env-row-hover)] px-2.5 py-0.5 align-middle text-xs font-semibold text-[var(--env-text)]">
                {t(STATE_KEY[access.state])}
              </span>
            </div>
            <div className="mt-2 text-sm text-[var(--env-muted)]">
              {access.state === "trialing" && access.trialDaysLeft !== null && (
                <>{t("trialEndsIn", { count: access.trialDaysLeft })}</>
              )}
              {access.state === "active" && access.currentPeriodEnd && (
                <>
                  {access.cancelAtPeriodEnd
                    ? t("endsOn", { date: access.currentPeriodEnd.slice(0, 10) })
                    : t("renewsOn", { date: access.currentPeriodEnd.slice(0, 10) })}
                  {cycleLabel ? ` · ${t("billedCycle", { cycle: cycleLabel })}` : ""}
                </>
              )}
              {access.message && <div className={alert ? "font-semibold text-red-700 dark:text-red-300" : ""}>{access.message}</div>}
            </div>
            {info.usage && (
              <div className="mt-2 text-xs text-[var(--env-muted)]">
                {t("usageSummary", {
                  mailboxes: info.usage.mailboxCount,
                  maxMailboxes: info.usage.maxMailboxes > 0 ? String(info.usage.maxMailboxes) : t("unlimited"),
                  domains: info.usage.domainCount,
                  maxDomains: info.usage.maxDomains >= 0 ? String(info.usage.maxDomains) : t("unlimited"),
                })}
              </div>
            )}
          </div>
          {info.canManageBilling && (
            <button
              type="button"
              onClick={() => void openPortal()}
              disabled={busy === "portal"}
              className="inline-flex items-center gap-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-4 py-2 text-sm font-semibold hover:bg-[var(--env-row-hover)] disabled:opacity-60"
            >
              {busy === "portal" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
              {t("invoicesCardCancel")}
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </button>
          )}
        </div>
      </div>

      {access.state === "exempt" && (
        <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5 text-sm text-[var(--env-muted)]">
          <p>{t("platformAccountNote")}</p>
          <a
            href="/superadmin"
            className="mt-3 inline-flex items-center gap-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-4 py-2 text-sm font-semibold text-[var(--env-text)] hover:bg-[var(--env-row-hover)]"
          >
            {t("manageInPlatformAdmin")}
            <ExternalLink className="h-3.5 w-3.5 opacity-60" />
          </a>
        </div>
      )}

      {access.state !== "exempt" && info.isOwner === false && (
        <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5 text-sm text-[var(--env-muted)]">
          {t("ownerOnlyBilling")}
        </div>
      )}

      {access.state !== "exempt" && info.isOwner !== false && (
        <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold">{info.hasSubscription && access.state === "active" ? t("changePlan") : t("chooseAPlan")}</h2>
            <div className="inline-flex rounded-full border border-[var(--env-card-border)] p-1 text-xs">
              {(["yearly", "monthly", "once"] as const)
                .filter((c) => c !== "once" || info.plans.some((p) => p.available.once))
                .map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCycle(c)}
                  className={`rounded-full px-3 py-1 font-semibold ${cycle === c ? "bg-[var(--env-text)] text-[var(--env-card-bg)]" : "text-[var(--env-muted)]"}`}
                >
                  {c === "yearly" ? t("cycleYearlyLabel") : c === "monthly" ? t("cycleMonthlyLabel") : t("cycleOnceLabel")}
                </button>
              ))}
            </div>
          </div>

          {!info.checkoutReady && (
            <p className="mt-3 text-xs text-amber-700">{t("paymentsNotConfigured")}</p>
          )}
          {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {info.plans.map((p) => {
              const isCurrent = info.currentPlan === p.id && access.state === "active" && (access.billingCycle || cycle) === cycle;
              const tooSmall = Boolean(p.tooSmall);
              const price = cycle === "monthly" ? p.monthlyPriceUsd : p.yearlyPriceUsd;
              const available = Boolean(p.available[cycle]) && info.checkoutReady;
              const subscribed = info.hasSubscription && access.state === "active" && access.billingCycle !== "once";
              return (
                <div
                  key={p.id}
                  className={`flex flex-col rounded-2xl border p-4 ${isCurrent ? "border-[var(--env-text)]" : "border-[var(--env-card-border)]"}`}
                >
                  <div className="text-sm font-bold">{p.name}</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {cycle === "once" ? (
                      <>
                        ${p.oneTimeYearPriceUsd ?? price * 12}
                        <span className="text-xs font-medium text-[var(--env-muted)]"> {t("perYear")}</span>
                      </>
                    ) : (
                      <>
                        ${price}
                        <span className="text-xs font-medium text-[var(--env-muted)]">{t("perMoShort")}</span>
                      </>
                    )}
                  </div>
                  <div className="text-[12px] text-[var(--env-muted)]">
                    {cycle === "yearly"
                      ? t("billedYearlyWholeTeam", { price: price * 12 })
                      : cycle === "once"
                        ? t("paidOnceWholeTeam")
                        : t("billedMonthlyWholeTeam")}
                  </div>
                  <ul className="mt-3 flex-1 space-y-1 text-xs text-[var(--env-muted)]">
                    <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />{t("upToMailboxes", { count: p.maxMailboxes })}</li>
                    <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />{p.maxDomains < 0 ? t("unlimitedDomains") : t("domainsCount", { count: p.maxDomains })}</li>
                    <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />{t("pooledStorage", { size: storage(p.pooledStorageBytes) })}</li>
                    {(PLAN_EXTRA_KEYS[p.id] ?? []).map((fk) => (
                      <li key={fk} className="flex gap-1.5"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />{t(fk)}</li>
                    ))}
                  </ul>
                  {p.tooSmall && !isCurrent && <p className="mt-3 text-xs text-[var(--env-muted)]">{p.tooSmall}</p>}
                  <button
                    type="button"
                    disabled={(isCurrent && cycle !== "once") || tooSmall || !available || Boolean(busy) || Boolean(paid)}
                    onClick={() => void choose(p.id)}
                    className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--env-accent)] px-3 py-2 text-sm font-semibold text-[var(--env-text)] hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === p.id && <Loader2 className="h-4 w-4 animate-spin" />}
                    {isCurrent && cycle !== "once"
                      ? t("currentPlanButton")
                      : tooSmall
                        ? t("tooSmallForTeam")
                        : cycle === "once"
                          ? isCurrent ? t("addAnotherYear") : t("payForOneYear")
                          : subscribed ? t("switchPlan") : t("choosePlanButton")}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-xs text-[var(--env-muted)]">
            {t("billingFooter", { note: cycle === "once" ? t("billingFooterOnce") : t("billingFooterRecurring") })}{" "}
            <a href="/refund" target="_blank" rel="noopener noreferrer" className="underline">{t("refundPolicy")}</a>
          </p>
        </div>
      )}

      {access.state !== "exempt" && info.isOwner !== false && info.storageAddon && info.usage && !paid && (
        <ExtraStorageCard
          key={info.storageAddon.current?.blocks ?? 0}
          addon={info.storageAddon}
          usedBytes={info.usage.pooledUsedBytes}
          totalBytes={info.usage.pooledQuotaBytes}
          onNotify={onNotify}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}
