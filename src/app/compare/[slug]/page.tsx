import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import React from "react";
import { CheckCircle2 } from "lucide-react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { SavingsCalculator } from "@/components/marketing/SavingsCalculator";
import { COMPARISONS, getComparisonBySlug } from "@/lib/marketing/comparisons";
import { pageMetadata } from "@/lib/marketing/seo";

export function generateStaticParams() {
  return COMPARISONS.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = getComparisonBySlug(slug);
  if (!data) return { title: "Comparison" };
  return pageMetadata({
    title: data.headline,
    description: data.subheadline,
    path: `/compare/${data.slug}`,
  });
}

export default async function ComparisonDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = getComparisonBySlug(slug);
  if (!data) notFound();

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <MarketingNav />

      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <Link
          href="/compare"
          className="text-xs font-medium text-copper-700 hover:text-copper-700"
        >
          ← All comparisons
        </Link>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          {data.headline}
        </h1>
        <p className="mt-3 text-base text-slate-600">{data.subheadline}</p>
        <p className="mt-4 text-sm leading-relaxed text-slate-700">
          {data.summary}
        </p>

        <div className="mt-10 overflow-hidden rounded-2xl border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Feature</th>
                <th className="px-5 py-3.5 font-semibold text-copper-700">
                  Zinq Mail
                </th>
                <th className="px-5 py-3.5 font-semibold">
                  {data.competitorName}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r) => (
                <tr key={r.feature}>
                  <td className="px-5 py-3.5 font-medium text-slate-900">
                    {r.feature}
                  </td>
                  <td className="px-5 py-3.5 text-emerald-700">{r.zinq}</td>
                  <td className="px-5 py-3.5 text-slate-600">{r.competitor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-10 rounded-2xl border border-copper-100 bg-copper-50/50 p-6">
          <h2 className="text-base font-semibold text-slate-900">
            When Zinq Mail is the better fit
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-700">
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
