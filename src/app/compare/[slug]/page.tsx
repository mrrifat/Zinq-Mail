import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import React from "react";
import { CheckCircle2 } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { SavingsCalculator } from "@/components/marketing/SavingsCalculator";
import { COMPARISONS, getComparisonBySlug } from "@/lib/marketing/comparisons";
import { localePath } from "@/lib/marketing/i18n";
import { getMarketingLocale } from "@/lib/marketing/i18n-server";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";

export function generateStaticParams() {
  return COMPARISONS.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const locale = await getMarketingLocale();
  const data = getComparisonBySlug(slug);
  if (!data) return { title: "Comparison" };
  return pageMetadata({
    title: data.headline,
    // The one-line subheadline is too short for a search snippet on its own.
    description: `${data.headline}: ${data.subheadline} Compare price, mail app support, shared inboxes and self-hosting side by side.`,
    path: `/compare/${data.slug}`,
    locale,
  });
}

export default async function ComparisonDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.compare" });
  const lp = (p: string) => localePath(p, locale);
  const data = getComparisonBySlug(slug);
  if (!data) notFound();

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: breadcrumbJsonLd([
            [t("title"), lp("/compare")],
            [data.headline, lp(`/compare/${data.slug}`)],
          ]),
        }}
      />
      <MarketingNav />

      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <Link
          href={lp("/compare")}
          className="text-xs font-medium text-copper-700 hover:text-copper-700"
        >
          {t("allComparisons")}
        </Link>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#11151B] sm:text-4xl">
          {data.headline}
        </h1>
        <p className="mt-3 text-base text-[#5A6370]">{data.subheadline}</p>
        <p className="mt-4 text-sm leading-relaxed text-[#5A6370]">
          {data.summary}
        </p>

        <div className="mt-10 overflow-hidden rounded-3xl border border-[#E3E6DE] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7F8F4] text-xs uppercase text-[#5A6370]">
              <tr>
                <th className="px-5 py-3.5 font-semibold">{t("feature")}</th>
                <th className="px-5 py-3.5 font-semibold text-copper-700">
                  Zinq Mail
                </th>
                <th className="px-5 py-3.5 font-semibold">
                  {data.competitorName}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E6DE]">
              {data.rows.map((r) => (
                <tr key={r.feature}>
                  <td className="px-5 py-3.5 font-medium text-[#11151B]">
                    {r.feature}
                  </td>
                  <td className="px-5 py-3.5 text-[#B4481C]">{r.zinq}</td>
                  <td className="px-5 py-3.5 text-[#5A6370]">{r.competitor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-10 rounded-2xl border border-copper-100 bg-copper-50/50 p-6">
          <h2 className="text-base font-semibold text-[#11151B]">
            {t("whenBetter")}
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm text-[#5A6370]">
            {data.bestForZinq.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-copper-700" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-12">
          <SavingsCalculator />
        </div>
      </main>

      <MarketingFooter />
    </div>
  );
}
