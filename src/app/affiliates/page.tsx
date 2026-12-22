import type { Metadata } from "next";
import Link from "next/link";
import { BadgePercent, Link2, Repeat, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import {
  AFFILIATE_COMMISSION_MONTHS,
  AFFILIATE_COMMISSION_PERCENT,
  AFFILIATE_COOKIE_DAYS,
  AFFILIATE_JOIN_URL,
  AFFILIATE_MIN_PAYOUT,
} from "@/lib/cloud/affiliate-config";
import { localePath } from "@/lib/marketing/i18n";
import { getMarketingLocale } from "@/lib/marketing/i18n-server";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.affiliates" });
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription", {
      percent: AFFILIATE_COMMISSION_PERCENT,
      months: AFFILIATE_COMMISSION_MONTHS,
    }),
    path: "/affiliates",
    locale,
  });
}

const JOIN_HREF =
  AFFILIATE_JOIN_URL ||
  "mailto:support@zinqmail.com?subject=Zinq%20Mail%20affiliate%20program";

export default async function AffiliatesPage() {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.affiliates" });
  const lp = (p: string) => localePath(p, locale);
  const external = JOIN_HREF.startsWith("http");

  const steps = [
    { icon: Link2, title: t("step1Title"), body: t("step1Body") },
    { icon: BadgePercent, title: t("step2Title"), body: t("step2Body") },
    {
      icon: Repeat,
      title: t("step3Title"),
      body: t("step3Body", {
        percent: AFFILIATE_COMMISSION_PERCENT,
        months: AFFILIATE_COMMISSION_MONTHS,
      }),
    },
    {
      icon: Wallet,
      title: t("step4Title"),
      body: t("step4Body", { minPayout: AFFILIATE_MIN_PAYOUT }),
    },
  ];

  const faq = [
    { q: t("faq1Q"), a: t("faq1A") },
    { q: t("faq2Q"), a: t("faq2A") },
    { q: t("faq3Q"), a: t("faq3A", { days: AFFILIATE_COOKIE_DAYS }) },
    { q: t("faq4Q"), a: t("faq4A") },
    { q: t("faq5Q"), a: t("faq5A", { minPayout: AFFILIATE_MIN_PAYOUT }) },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: breadcrumbJsonLd([[t("badge"), lp("/affiliates")]]),
        }}
      />
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <span className="inline-block rounded-full bg-copper-50 px-3 py-1 text-xs font-semibold text-copper-700">
            {t("badge")}
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#11151B] sm:text-5xl">
            {t("title", { percent: AFFILIATE_COMMISSION_PERCENT })}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-[#5A6370]">
            {t("subtitle", {
              percent: AFFILIATE_COMMISSION_PERCENT,
              months: AFFILIATE_COMMISSION_MONTHS,
            })}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a
              href={JOIN_HREF}
              {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
              className="rounded-full bg-copper-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-copper-700"
            >
              {AFFILIATE_JOIN_URL ? t("join") : t("applyEmail")}
            </a>
            <Link
              href="/affiliate-terms"
              className="rounded-full border border-[#E3E6DE] px-5 py-2.5 text-sm font-semibold text-[#11151B] hover:bg-white"
            >
              {t("readTerms")}
            </Link>
          </div>
        </div>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ icon: Icon, title, body }, i) => (
            <div key={title} className="rounded-3xl border border-[#E3E6DE] bg-white p-6">
              <Icon className="h-5 w-5 text-copper-700" />
              <h2 className="mt-3 text-sm font-semibold text-[#11151B]">
                {i + 1}. {title}
              </h2>
              <p className="mt-2 text-sm text-[#5A6370]">{body}</p>
            </div>
          ))}
        </div>

        <div className="mt-16 rounded-3xl border border-[#E3E6DE] bg-white p-8">
          <h2 className="text-xl font-bold text-[#11151B]">{t("worthTitle")}</h2>
          <p className="mt-2 text-sm text-[#5A6370]">
            {t("worthBody", {
              one: Math.round((228 * AFFILIATE_COMMISSION_PERCENT) / 100),
              ten: Math.round((2280 * AFFILIATE_COMMISSION_PERCENT) / 100),
            })}
          </p>
        </div>

        <div className="mt-16">
          <h2 className="text-xl font-bold text-[#11151B]">{t("faqTitle")}</h2>
          <dl className="mt-6 space-y-6">
            {faq.map(({ q, a }) => (
              <div key={q}>
                <dt className="text-sm font-semibold text-[#11151B]">{q}</dt>
                <dd className="mt-1 text-sm text-[#5A6370]">{a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
