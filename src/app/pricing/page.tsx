import type { Metadata } from "next";
import Link from "next/link";
import React from "react";
import { Check } from "lucide-react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { SavingsCalculator } from "@/components/marketing/SavingsCalculator";
import { ZINQ_PLANS } from "@/lib/cloud/plans";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";
import { SITE_URL } from "@/lib/marketing/site";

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
  ];

  const secondaryBtn =
    "mt-6 block rounded-full border border-[#E5E7EB] bg-white px-4 py-2.5 text-center text-sm font-medium text-[#111827] transition hover:bg-[#F8F9FB]";
  const primaryBtn =
    "mt-6 block rounded-full mk-btn-primary px-4 py-2 text-center text-sm font-medium text-white transition";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Zinq Mail",
    applicationCategory: "CommunicationApplication",
    operatingSystem: "Web, iOS, Android, macOS, Windows, Linux",
    url: `${SITE_URL}/pricing`,
    offers: cloudPlans.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      description: `Up to ${plan.maxMailboxes} mailboxes, billed yearly`,
      price: String(plan.yearlyPriceUsd),
      priceCurrency: "USD",
      url: `${SITE_URL}/signup?plan=${plan.id}`,
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: String(plan.yearlyPriceUsd),
        priceCurrency: "USD",
        unitCode: "MON",
      },
    })),
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd([["Pricing", "/pricing"]]) }} />
      <MarketingNav />

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#111827] sm:text-5xl">
            Business email pricing: one flat price per team.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-[#4B5563]">
            One price for your whole team. Every team plan starts with a 14-day free trial.
          </p>
        </div>

        {/* Plan Cards */}
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FREE_MAIL_ENABLED && (
            <div className="flex flex-col justify-between rounded-3xl mk-card bg-white p-6">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#111827]">
                    Zinq Free
                  </span>
                  <span className="text-[12px] text-[#6B7280]">
                    zinqmail.app or zinq.im
                  </span>
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-3xl font-semibold tabular-nums text-[#111827]">$0</span>
                  <span className="text-xs text-[#6B7280]">personal forever</span>
                </div>
                <p className="mt-2 text-xs text-[#4B5563]">
                  A free personal inbox on @zinqmail.app or @zinq.im. The same name on the other domain is held for you.
                </p>
                <ul className="mt-5 space-y-2 text-xs text-[#4B5563]">
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> 1 GB personal storage</li>
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> Your name held on both domains</li>
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> Native IMAP &amp; SMTP access</li>
                </ul>
              </div>
              <Link href="/free" prefetch={false} className={secondaryBtn}>
                Claim free address
              </Link>
            </div>
          )}

          {/* Self-Hosted */}
          <div className="flex flex-col justify-between rounded-3xl mk-card bg-white p-6">
            <div>
              <div className="text-sm font-semibold text-[#111827]">
                Community (Self-Hosted)
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tabular-nums text-[#111827]">$0</span>
                <span className="text-xs text-[#6B7280]">AGPL-3.0 forever</span>
              </div>
              <p className="mt-2 text-xs text-[#4B5563]">
                Run the full Zinq Mail stack on your own server with Docker.
              </p>
              <ul className="mt-5 space-y-2 text-xs text-[#4B5563]">
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> Unlimited mailboxes (hardware-bound)</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> SQLite or PostgreSQL</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> Full SMTP, Submission &amp; IMAP</li>
              </ul>
            </div>
            <Link href="/docs/docker-production" className={secondaryBtn}>
              Read self-hosting docs
            </Link>
          </div>

          {cloudPlans.map((plan) => {
            const isTeam = plan.id === "team";
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-3xl bg-white p-6 ${
                  isTeam
                    ? "mk-card-featured"
                    : "mk-card"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#111827]">
                      {plan.name}
                    </span>
                    {isTeam && (
                      <span className="text-[12px] font-medium text-[#B4481C]">
                        Most teams
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-semibold tabular-nums text-[#111827]">
                      ${plan.yearlyPriceUsd}
                    </span>
                    <span className="text-xs text-[#6B7280]">
                      /mo billed yearly (${plan.monthlyPriceUsd}/mo monthly)
                    </span>
                  </div>
                  <ul className="mt-5 space-y-2 text-xs text-[#4B5563]">
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      Up to {plan.maxMailboxes} mailboxes
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      {formatStorage(plan.pooledStorageBytes)}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      {plan.maxDomains === -1
                        ? "Unlimited custom domains"
                        : `${plan.maxDomains} custom ${plan.maxDomains === 1 ? "domain" : "domains"}`}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      {plan.dailySendLimitPerMailbox} outbound sends/mailbox/day
                    </li>
                  </ul>
                </div>

                <Link
                  href={`/signup?plan=${plan.id}`}
                  prefetch={false}
                  className={isTeam ? primaryBtn : secondaryBtn}
                >
                  Start free trial
                </Link>
              </div>
            );
          })}
        </div>

        <p className="mt-8 text-center text-sm text-[#4B5563]">
          Need more than 200 mailboxes? Enterprise from $499/mo.{" "}
          <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] hover:underline">
            Contact us
          </a>
        </p>

        {/* Billing notes */}
        <section className="mx-auto mt-12 max-w-3xl rounded-3xl mk-card bg-white p-6 text-sm text-[#4B5563]">
          <h2 className="text-base font-semibold text-[#111827]">Billing, plainly</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li>Every new Zinq Mail organization gets a 14-day free trial. No card required, and nothing is charged unless you choose a plan.</li>
            <li>Prices are in US dollars. Taxes may be added at checkout depending on where you live.</li>
            <li>Payments are processed by our reseller and Merchant of Record, Creem. Your receipt and invoice come from Creem.</li>
            <li>Plans renew automatically. Cancel any time and keep access until the end of the period you paid for.</li>
            <li>
              If you pay and change your mind, you get a full refund of your first payment within 14 days. See our{" "}
              <Link href="/refund" className="text-[#B4481C] hover:underline">Refund Policy</Link>,{" "}
              <Link href="/terms" className="text-[#B4481C] hover:underline">Terms</Link> and{" "}
              <Link href="/privacy" className="text-[#B4481C] hover:underline">Privacy Policy</Link>.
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
