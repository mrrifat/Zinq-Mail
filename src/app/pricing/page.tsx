import type { Metadata } from "next";
import Link from "next/link";
import React from "react";
import { Check } from "lucide-react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { SavingsCalculator } from "@/components/marketing/SavingsCalculator";
import { ZINQ_PLANS } from "@/lib/cloud/plans";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Pricing: Flat-Price Business Email for Teams",
  description:
    "One flat price per team, not per user: 3 mailboxes from $4/mo, 15 for $19/mo, 50 for $49/mo (billed yearly). 14-day free trial. Self-hosting is free under AGPL-3.0.",
  path: "/pricing",
});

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
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold tracking-tight text-[#11151B] sm:text-5xl">
            Simple flat-band pricing
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-[#5A6370]">
            One predictable price for your whole team band. No per-seat surprises
            when you add aliases, shared inboxes, or new hires.
          </p>
        </div>

        {/* Cloud Plan Cards */}
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {/* Zinq Free (zinqmail.app / zinq.im) */}
          {FREE_MAIL_ENABLED && (
          <div className="flex flex-col justify-between rounded-2xl border border-[#262E38] bg-[#11151B] p-6 text-white">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">
                  Zinq Free
                </span>
                <span className="rounded-full bg-[#E8693A]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#E8693A]">
                  zinqmail.app or zinq.im
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-white">$0</span>
                <span className="text-xs text-[#9AA3AE]">personal forever</span>
              </div>
              <p className="mt-2 text-xs text-[#9AA3AE]">
                A free personal inbox on @zinqmail.app or @zinq.im. The same name on the other domain is held for you.
              </p>
              <ul className="mt-5 space-y-2 text-xs text-[#9AA3AE]">
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#E8693A]" /> 1 GB personal storage</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#E8693A]" /> Your name held on both domains</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#E8693A]" /> Native IMAP &amp; SMTP access</li>
              </ul>
            </div>
            <Link
              href="/free"
              prefetch={false}
              className="mt-6 block rounded-lg bg-[#E8693A] px-4 py-2 text-center text-sm font-semibold text-[#11151B] hover:brightness-95"
            >
              Claim your free address
            </Link>
          </div>
          )}

          {/* Self-Hosted */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E3E6DE] bg-white p-6">
            <div>
              <div className="text-sm font-semibold text-[#11151B]">
                Community (Self-Hosted)
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-[#11151B]">$0</span>
                <span className="text-xs text-[#5A6370]">AGPL-3.0 forever</span>
              </div>
              <p className="mt-2 text-xs text-[#5A6370]">
                Run the full Zinq Mail stack on your own VPS with Docker.
              </p>
              <ul className="mt-5 space-y-2 text-xs text-[#5A6370]">
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#B4481C]" /> Unlimited mailboxes (hardware-bound)</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#B4481C]" /> SQLite or PostgreSQL + Backblaze B2</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#B4481C]" /> Full SMTP, Submission &amp; IMAP</li>
              </ul>
            </div>
            <Link
              href="/docs/self-hosting"
              className="mt-6 block rounded-lg border border-[#E3E6DE] bg-white px-4 py-2 text-center text-sm font-medium text-[#11151B] hover:bg-[#F7F8F4]"
            >
              Read self-hosting docs
            </Link>
          </div>

          {cloudPlans.map((plan) => {
            const highlighted = plan.id === "team" || plan.id === "business";
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-6 ${
                  highlighted
                    ? "border-copper-500 ring-1 ring-copper-500/20"
                    : "border-[#E3E6DE]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#11151B]">
                      {plan.name}
                    </span>
                    {plan.id === "team" && (
                      <span className="rounded-full bg-copper-50 px-2.5 py-0.5 text-[11px] font-medium text-copper-700">
                        Most Popular
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-bold text-[#11151B]">
                      ${plan.yearlyPriceUsd}
                    </span>
                    <span className="text-xs text-[#5A6370]">
                      /mo billed yearly (${plan.monthlyPriceUsd}/mo monthly)
                    </span>
                  </div>
                  <ul className="mt-5 space-y-2 text-xs text-[#5A6370]">
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#B4481C]" />
                      {plan.maxMailboxes === -1
                        ? "Custom / unlimited mailboxes"
                        : `Up to ${plan.maxMailboxes} mailboxes`}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#B4481C]" />
                      {formatStorage(plan.pooledStorageBytes)}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#B4481C]" />
                      {plan.maxDomains === -1
                        ? "Unlimited custom domains"
                        : `${plan.maxDomains} custom ${plan.maxDomains === 1 ? "domain" : "domains"}`}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#B4481C]" />
                      {plan.dailySendLimitPerMailbox} outbound sends/mailbox/day
                    </li>
                  </ul>
                </div>

                <Link
                  href="/signup"
                  prefetch={false}
                  className={`mt-6 block rounded-lg px-4 py-2 text-center text-sm font-medium ${
                    highlighted
                      ? "bg-copper-500 text-[#11151B] hover:bg-copper-600"
                      : "bg-[#11151B] text-white hover:bg-[#1B222B]"
                  }`}
                >
                  Choose {plan.name}
                </Link>
              </div>
            );
          })}
        </div>

        {/* Billing notes */}
        <section className="mx-auto mt-12 max-w-3xl rounded-2xl border border-[#E3E6DE] bg-white p-6 text-sm text-[#5A6370]">
          <h2 className="text-base font-semibold text-[#11151B]">Billing, plainly</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li>Every new Zinq Cloud organisation gets a 14-day free trial. No card required.</li>
            <li>Prices are in US dollars. Taxes may be added at checkout depending on where you live.</li>
            <li>Payments are processed by our reseller and Merchant of Record, Creem. Your receipt and invoice come from Creem.</li>
            <li>Plans renew automatically. Cancel any time and keep access until the end of the period you paid for.</li>
            <li>
              14-day money-back guarantee on your first payment. See our{" "}
              <Link href="/refund" className="text-copper-700 underline">Refund Policy</Link>,{" "}
              <Link href="/terms" className="text-copper-700 underline">Terms</Link> and{" "}
              <Link href="/privacy" className="text-copper-700 underline">Privacy Policy</Link>.
            </li>
          </ul>
        </section>

        {/* Interactive Calculator */}
        <section className="mt-16">
          <SavingsCalculator />
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
