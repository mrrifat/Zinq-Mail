import type { Metadata } from "next";
import Link from "next/link";
import React from "react";
import { Check } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { SavingsCalculator } from "@/components/marketing/SavingsCalculator";
import { ZINQ_PLANS } from "@/lib/cloud/plans";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { localePath } from "@/lib/marketing/i18n";
import { getMarketingLocale } from "@/lib/marketing/i18n-server";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";
import { SITE_URL } from "@/lib/marketing/site";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.pricing" });
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription"),
    path: "/pricing",
    locale,
  });
}

export default async function PricingPage() {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.pricing" });
  const lp = (p: string) => localePath(p, locale);

  const cloudPlans = [
    ZINQ_PLANS.solo,
    ZINQ_PLANS.team,
    ZINQ_PLANS.business,
    ZINQ_PLANS.scale,
  ];

  const formatStorage = (bytes: number): string => {
    const tb = 1024 * 1024 * 1024 * 1024;
    const gb = 1024 * 1024 * 1024;
    if (bytes >= tb) return t("pooledTb", { count: Math.round(bytes / tb) });
    return t("pooledGb", { count: Math.round(bytes / gb) });
  };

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
    url: `${SITE_URL}${lp("/pricing")}`,
    offers: cloudPlans.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      description: t("upToMailboxes", { count: plan.maxMailboxes }),
      price: String(plan.yearlyPriceUsd),
      priceCurrency: "USD",
      url: `${SITE_URL}${lp(`/signup?plan=${plan.id}`)}`,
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
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd([[t("metaTitle"), lp("/pricing")]]) }} />
      <MarketingNav />

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#111827] sm:text-5xl">
            {t("heroTitle")}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-[#4B5563]">
            {t("heroSubtitle")}
          </p>
        </div>

        {/* Plan Cards */}
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FREE_MAIL_ENABLED && (
            <div className="flex flex-col justify-between rounded-3xl mk-card bg-white p-6">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#111827]">
                    {t("freeName")}
                  </span>
                  <span className="text-[12px] text-[#6B7280]">
                    {t("freeDomains")}
                  </span>
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-3xl font-semibold tabular-nums text-[#111827]">$0</span>
                  <span className="text-xs text-[#6B7280]">{t("freePeriod")}</span>
                </div>
                <p className="mt-2 text-xs text-[#4B5563]">{t("freeDesc")}</p>
                <ul className="mt-5 space-y-2 text-xs text-[#4B5563]">
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> {t("freeFeat1")}</li>
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> {t("freeFeat2")}</li>
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> {t("freeFeat3")}</li>
                </ul>
              </div>
              <Link href={lp("/free")} prefetch={false} className={secondaryBtn}>
                {t("freeCta")}
              </Link>
            </div>
          )}

          {/* Self-Hosted */}
          <div className="flex flex-col justify-between rounded-3xl mk-card bg-white p-6">
            <div>
              <div className="text-sm font-semibold text-[#111827]">
                {t("selfName")}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tabular-nums text-[#111827]">$0</span>
                <span className="text-xs text-[#6B7280]">{t("selfPeriod")}</span>
              </div>
              <p className="mt-2 text-xs text-[#4B5563]">{t("selfDesc")}</p>
              <ul className="mt-5 space-y-2 text-xs text-[#4B5563]">
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> {t("selfFeat1")}</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> {t("selfFeat2")}</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-[#6B7280]" /> {t("selfFeat3")}</li>
              </ul>
            </div>
            <Link href={lp("/docs/docker-production")} className={secondaryBtn}>
              {t("selfCta")}
            </Link>
          </div>

          {cloudPlans.map((plan) => {
            const isTeam = plan.id === "team";
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-3xl bg-white p-6 ${
                  isTeam ? "mk-card-featured" : "mk-card"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#111827]">
                      {plan.name}
                    </span>
                    {isTeam && (
                      <span className="text-[12px] font-medium text-[#B4481C]">
                        {t("mostTeams")}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-semibold tabular-nums text-[#111827]">
                      ${plan.yearlyPriceUsd}
                    </span>
                    <span className="text-xs text-[#6B7280]">
                      {t("perMoYearly", { monthly: plan.monthlyPriceUsd })}
                    </span>
                  </div>
                  <ul className="mt-5 space-y-2 text-xs text-[#4B5563]">
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      {t("upToMailboxes", { count: plan.maxMailboxes })}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      {formatStorage(plan.pooledStorageBytes)}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      {plan.maxDomains === -1
                        ? t("unlimitedDomains")
                        : plan.maxDomains === 1
                          ? t("oneDomain")
                          : t("manyDomains", { count: plan.maxDomains })}
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-[#6B7280]" />
                      {t("dailySends", { count: plan.dailySendLimitPerMailbox })}
                    </li>
                  </ul>
                </div>

                <Link
                  href={lp(`/signup?plan=${plan.id}`)}
                  prefetch={false}
                  className={isTeam ? primaryBtn : secondaryBtn}
                >
                  {t("startTrial")}
                </Link>
              </div>
            );
          })}
        </div>

        <p className="mt-8 text-center text-sm text-[#4B5563]">
          {t("enterpriseBefore")}{" "}
          <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] hover:underline">
            {t("enterpriseLink")}
          </a>
        </p>

        {/* Billing notes */}
        <section className="mx-auto mt-12 max-w-3xl rounded-3xl mk-card bg-white p-6 text-sm text-[#4B5563]">
          <h2 className="text-base font-semibold text-[#111827]">{t("billingTitle")}</h2>
          <ul className="mt-3 list-disc space-y-1.5 ps-5">
            <li>{t("billing1")}</li>
            <li>{t("billing2")}</li>
            <li>{t("billing3")}</li>
            <li>{t("billing4")}</li>
            <li>
              {t("billing5Before")}{" "}
              <Link href="/refund" className="text-[#B4481C] hover:underline">{t("billingRefundLink")}</Link>,{" "}
              <Link href="/terms" className="text-[#B4481C] hover:underline">{t("billingTermsLink")}</Link>{" "}
              {t("billingAnd")}{" "}
              <Link href="/privacy" className="text-[#B4481C] hover:underline">{t("billingPrivacyLink")}</Link>.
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
