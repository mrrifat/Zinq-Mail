"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, CreditCard, ExternalLink, Loader2 } from "lucide-react";
import { ExtraStorageCard, type StorageAddonInfo } from "@/components/ExtraStorageCard";
import { ReferCard } from "@/components/ReferCard";
import { sendRequest } from "@/lib/client-request";

interface PlanOption {
  id: "solo" | "team" | "business" | "scale";
  name: string;
  maxMailboxes: number;
  maxDomains: number;
  pooledStorageBytes: number;
  yearlyPriceUsd: number;
  monthlyPriceUsd: number;
  oneTimeYearPriceUsd?: number;
  available: { yearly: boolean; monthly: boolean; once?: boolean };
}

/** What a plan adds besides size. Keep in step with BRANDING_PLANS and getEnterpriseStatus. */
const PLAN_EXTRAS: Partial<Record<PlanOption["id"], string[]>> = {
  business: ["Your own logo and colour, also on invites and booking pages", "Sign in at mail.yourcompany.com", "One company signature for everyone", "Usage reports"],
  scale: ["Everything in Business", "Single sign-on", "Full audit log with download", "Retention and legal hold", "Security reports"],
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

const STATE_LABEL: Record<BillingInfo["access"]["state"], string> = {
  exempt: "Platform account",
  trialing: "Free trial",
  trial_expired: "Trial ended",
  active: "Active",
  past_due: "Payment failed",
  canceled: "Canceled",
};

export function BillingPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [info, setInfo] = useState<BillingInfo | null>(null);
  const [cycle, setCycle] = useState<"yearly" | "monthly" | "once">("yearly");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/cloud/billing", { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      setError(data?.error || "Could not load billing");
      return;
    }
    setInfo(data);
    if (data.access?.billingCycle === "monthly" || data.access?.billingCycle === "once") setCycle(data.access.billingCycle);
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => void load());
    // Coming back from Creem checkout: the webhook may land a few seconds later.
    if (typeof window !== "undefined" && window.location.search.includes("billing=success")) {
      onNotify("Payment received. It shows here in a few seconds.");
      const t = setTimeout(() => void load(), 4000);
      return () => {
        cancelAnimationFrame(id);
        clearTimeout(t);
      };
    }
    return () => cancelAnimationFrame(id);
  }, [load, onNotify]);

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
      if (!res.ok) throw new Error(data.error || "Could not start checkout");
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      onNotify("Plan changed. The new limits apply in a few seconds.");
      setTimeout(() => void load(), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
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
      if (!res.ok || !data.url) throw new Error(data.error || "Could not open billing portal");
      window.open(data.url, "_blank", "noopener");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy("");
    }
  }

  if (!info) {
    return (
      <div className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-6 text-sm text-[var(--env-muted)]">
        {error || "Loading billing…"}
      </div>
    );
  }

  const { access } = info;
  const alert = access.state === "trial_expired" || access.state === "canceled" || access.state === "past_due";

  return (
    <div className="space-y-5">
      <div
        className={`rounded-2xl border p-5 ${
          alert
            ? "border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30"
            : "border-[var(--env-card-border)] bg-[var(--env-card-bg)]"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[12px] font-medium text-[var(--env-muted)]">Current plan</div>
            <div className="mt-1 text-xl font-bold capitalize">
              {info.currentPlan || "—"}{" "}
              <span className="ml-1 rounded-full bg-[var(--env-row-hover)] px-2.5 py-0.5 align-middle text-xs font-semibold text-[var(--env-text)]">
                {STATE_LABEL[access.state]}
              </span>
            </div>
            <div className="mt-2 text-sm text-[var(--env-muted)]">
              {access.state === "trialing" && access.trialDaysLeft !== null && (
                <>Trial ends in {access.trialDaysLeft} day{access.trialDaysLeft === 1 ? "" : "s"}. No card needed until then.</>
              )}
              {access.state === "active" && access.currentPeriodEnd && (
                <>
                  {access.cancelAtPeriodEnd ? "Ends" : "Renews"} on {access.currentPeriodEnd.slice(0, 10)}
                  {access.billingCycle ? ` · billed ${access.billingCycle}` : ""}
                </>
              )}
              {access.message && <div className={alert ? "font-semibold text-red-700 dark:text-red-300" : ""}>{access.message}</div>}
            </div>
            {info.usage && (
              <div className="mt-2 text-xs text-[var(--env-muted)]">
                {info.usage.mailboxCount} of {info.usage.maxMailboxes > 0 ? info.usage.maxMailboxes : "unlimited"} mailboxes ·{" "}
                {info.usage.domainCount} of {info.usage.maxDomains >= 0 ? info.usage.maxDomains : "unlimited"} domains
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
              Invoices, card &amp; cancel
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </button>
          )}
        </div>
      </div>

      {access.state === "exempt" && (
        <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5 text-sm text-[var(--env-muted)]">
          <p>
            This is the platform account, so it never pays and has no plans to pick. Customers see
            &quot;Choose a plan&quot; and &quot;Change plan&quot; here.
          </p>
          <a
            href="/superadmin"
            className="mt-3 inline-flex items-center gap-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-4 py-2 text-sm font-semibold text-[var(--env-text)] hover:bg-[var(--env-row-hover)]"
          >
            Manage every customer in Platform admin
            <ExternalLink className="h-3.5 w-3.5 opacity-60" />
          </a>
        </div>
      )}

      {access.state !== "exempt" && info.isOwner === false && (
        <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5 text-sm text-[var(--env-muted)]">
          Only an organization owner can change the plan or payment details. Ask your owner if something needs to change.
        </div>
      )}

      {access.state !== "exempt" && info.isOwner !== false && (
        <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold">{info.hasSubscription && access.state === "active" ? "Change plan" : "Choose a plan"}</h2>
            <div className="inline-flex rounded-full border border-[var(--env-card-border)] p-1 text-xs">
              {(["yearly", "monthly", "once"] as const)
                .filter((c) => c !== "once" || info.plans.some((p) => p.available.once))
                .map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCycle(c)}
                  className={`rounded-full px-3 py-1 font-semibold ${cycle === c ? "bg-[#11151B] text-white dark:bg-white dark:text-[#11151B]" : "text-slate-500"}`}
                >
                  {c === "yearly" ? "Yearly (save up to 20%)" : c === "monthly" ? "Monthly" : "Pay once for 1 year · Alipay"}
                </button>
              ))}
            </div>
          </div>

          {!info.checkoutReady && (
            <p className="mt-3 text-xs text-amber-700">Payments are not configured on this server yet.</p>
          )}
          {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {info.plans.map((p) => {
              const isCurrent = info.currentPlan === p.id && access.state === "active" && (access.billingCycle || cycle) === cycle;
              const tooSmall = info.usage ? p.maxMailboxes > 0 && info.usage.mailboxCount > p.maxMailboxes : false;
              const price = cycle === "monthly" ? p.monthlyPriceUsd : p.yearlyPriceUsd;
              const available = Boolean(p.available[cycle]) && info.checkoutReady;
              const subscribed = info.hasSubscription && access.state === "active" && access.billingCycle !== "once";
              return (
                <div
                  key={p.id}
                  className={`flex flex-col rounded-2xl border p-4 ${isCurrent ? "border-[#11151B] dark:border-white" : "border-[var(--env-card-border)]"}`}
                >
                  <div className="text-sm font-bold">{p.name}</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {cycle === "once" ? (
                      <>
                        ${p.oneTimeYearPriceUsd ?? price * 12}
                        <span className="text-xs font-medium text-[var(--env-muted)]"> /year</span>
                      </>
                    ) : (
                      <>
                        ${price}
                        <span className="text-xs font-medium text-[var(--env-muted)]">/mo</span>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--env-muted)]">
                    {cycle === "yearly"
                      ? `$${price * 12} billed yearly`
                      : cycle === "once"
                        ? "paid once for 12 months, no auto-renewal"
                        : "billed monthly"}{" "}
                    · whole team
                  </div>
                  <ul className="mt-3 flex-1 space-y-1 text-xs text-[var(--env-muted)]">
                    <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />Up to {p.maxMailboxes} mailboxes</li>
                    <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />{p.maxDomains < 0 ? "Unlimited" : p.maxDomains} domain{p.maxDomains === 1 ? "" : "s"}</li>
                    <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />{storage(p.pooledStorageBytes)} pooled storage</li>
                    {(PLAN_EXTRAS[p.id] ?? []).map((f) => (
                      <li key={f} className="flex gap-1.5"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />{f}</li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={(isCurrent && cycle !== "once") || tooSmall || !available || Boolean(busy)}
                    onClick={() => void choose(p.id)}
                    className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--env-accent)] px-3 py-2 text-sm font-semibold text-[var(--env-text)] hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === p.id && <Loader2 className="h-4 w-4 animate-spin" />}
                    {isCurrent && cycle !== "once"
                      ? "Current plan"
                      : tooSmall
                        ? "Too small for your team"
                        : cycle === "once"
                          ? isCurrent ? "Add another year" : "Pay for 1 year"
                          : subscribed ? "Switch" : "Choose"}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-xs text-[var(--env-muted)]">
            Payments are handled by Creem, who also charge any sales tax or VAT.{" "}
            {cycle === "once"
              ? "Pay once by card or Alipay (where available) for 12 months. It doesn't renew, so pay again before it ends."
              : "Switching plans charges or credits the difference right away."}{" "}
            Payments are not refunded, and you can cancel any time.{" "}
            <a href="/refund" target="_blank" rel="noopener noreferrer" className="underline">Refund Policy</a>
          </p>
        </div>
      )}

      {access.state !== "exempt" && info.isOwner !== false && info.storageAddon && info.usage && (
        <ExtraStorageCard
          key={info.storageAddon.current?.blocks ?? 0}
          addon={info.storageAddon}
          usedBytes={info.usage.pooledUsedBytes}
          totalBytes={info.usage.pooledQuotaBytes}
          onNotify={onNotify}
          onChanged={() => void load()}
        />
      )}

      <ReferCard />
    </div>
  );
}
