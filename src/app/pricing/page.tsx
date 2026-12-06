import type { Metadata } from "next";
import Link from "next/link";
import React from "react";
import { Check } from "lucide-react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { SavingsCalculator } from "@/components/marketing/SavingsCalculator";
import { ZINQ_PLANS } from "@/lib/cloud/plans";

export const metadata: Metadata = {
  title: "Pricing — Zinq Mail",
  description:
    "Flat-band email hosting pricing for teams, plus free AGPL-3.0 self-hosting and free @zinq.email accounts.",
};

function formatStorage(bytes: number): string {
  const tb = 1024 * 1024 * 1024 * 1024;
  const gb = 1024 * 1024 * 1024;
  if (bytes >= tb) return `${Math.round(bytes / tb)} TB pooled`;
  return `${Math.round(bytes / gb)} GB pooled`;
}

export default function PricingPage() {
  const cloudPlans = [
    ZINQ_PLANS.solo,
    ZINQ_PLANS.team,
    ZINQ_PLANS.business,
    ZINQ_PLANS.scale,
    ZINQ_PLANS.enterprise,
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <MarketingNav />

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
            Simple flat-band pricing
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-slate-600">
            One predictable price for your whole team band. No per-seat surprises
            when you add aliases, shared inboxes, or new hires.
          </p>
        </div>

        {/* Cloud Plan Cards */}
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {/* Zinq Free (zinq.email / zinq.im) */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#11151B] p-6 text-white">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">
                  Zinq Free
                </span>
                <span className="rounded-full bg-[#C6F24E]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#C6F24E]">
                  zinq.email &amp; zinq.im
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-white">$0</span>
                <span className="text-xs text-slate-400">personal forever</span>
              </div>
              <p className="mt-2 text-xs text-slate-300">
                Free personal inbox with both @zinq.email and @zinq.im addresses.
              </p>
              <ul className="mt-5 space-y-2 text-xs text-slate-300">
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#C6F24E]" /> 1 GB personal storage</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#C6F24E]" /> Dual @zinq.email + @zinq.im</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#C6F24E]" /> Native IMAP &amp; SMTP access</li>
              </ul>
            </div>
            <Link
              href="/free"
              className="mt-6 block rounded-lg bg-[#C6F24E] px-4 py-2 text-center text-sm font-semibold text-[#11151B] hover:brightness-95"
            >
              Claim @zinq.email
            </Link>
          </div>

          {/* Self-Hosted */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-6">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Community (Self-Hosted)
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-slate-900">$0</span>
                <span className="text-xs text-slate-500">AGPL-3.0 forever</span>
              </div>
              <p className="mt-2 text-xs text-slate-600">
                Run the full Zinq Mail stack on your own VPS with Docker.
              </p>
              <ul className="mt-5 space-y-2 text-xs text-slate-700">
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-600" /> Unlimited mailboxes (hardware-bound)</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-600" /> SQLite or PostgreSQL + Backblaze B2</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-600" /> Full SMTP, Submission &amp; IMAP</li>
              </ul>
            </div>
            <Link
              href="/docs/self-hosting"
              className="mt-6 block rounded-lg border border-slate-300 bg-white px-4 py-2 text-center text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              Read self-hosting docs
            </Link>
          </div>

          {cloudPlans.map((plan) => {
            const highlighted = plan.id === "team" || plan.id === "business";
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-2xl border p-6 ${
                  highlighted
                    ? "border-indigo-500 ring-1 ring-indigo-500/20"
                    : "border-slate-200"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">
                      {plan.name}
                    </span>
                    {plan.id === "team" && (
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
                        Most Popular
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-bold text-slate-900">
                      ${plan.yearlyPriceUsd}
                    </span>
                    <span className="text-xs text-slate-500">
                      /mo billed yearly (${plan.monthlyPriceUsd}/mo monthly)
                    </span>
                  </div>
                  <ul className="mt-5 space-y-2 text-xs text-slate-700">
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      {plan.maxMailboxes === -1
                        ? "Custom / unlimited mailboxes"
                        : `Up to ${plan.maxMailboxes} mailboxes`}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      {formatStorage(plan.pooledStorageBytes)}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      {plan.maxDomains === -1
                        ? "Unlimited custom domains"
                        : `${plan.maxDomains} custom ${plan.maxDomains === 1 ? "domain" : "domains"}`}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      {plan.dailySendLimitPerMailbox} outbound sends/mailbox/day
                    </li>
                  </ul>
                </div>

                <Link
                  href="/signup"
                  className={`mt-6 block rounded-lg px-4 py-2 text-center text-sm font-medium ${
                    highlighted
                      ? "bg-indigo-600 text-white hover:bg-indigo-500"
                      : "bg-slate-900 text-white hover:bg-slate-800"
                  }`}
                >
                  Choose {plan.name}
                </Link>
              </div>
            );
          })}
        </div>

        {/* Interactive Calculator */}
        <section className="mt-16">
          <SavingsCalculator />
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
