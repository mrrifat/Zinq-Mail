import type { Metadata } from "next";
import Link from "next/link";
import React from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { COMPARISONS } from "@/lib/marketing/comparisons";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Google Workspace, Microsoft 365, Proton & Fastmail Alternatives",
  description:
    "Compare Zinq Mail's flat team pricing and open-source email hosting with per-user providers like Google Workspace, Microsoft 365, Proton Mail and Fastmail.",
  path: "/compare",
});

export default function CompareIndexPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Compare Zinq Mail
        </h1>
        <p className="mt-3 max-w-2xl text-base text-slate-600">
          Detailed feature and cost comparisons against popular business and
          privacy email providers.
        </p>

        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          {COMPARISONS.map((c) => (
            <Link
              key={c.slug}
              href={`/compare/${c.slug}`}
              className="rounded-2xl border border-slate-200 p-6 transition hover:border-copper-300 hover:shadow-sm"
            >
              <h2 className="text-lg font-semibold text-slate-900">
                {c.headline}
              </h2>
              <p className="mt-2 text-sm text-slate-600">{c.subheadline}</p>
              <div className="mt-4 flex flex-wrap gap-3 text-xs">
                <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                  Zinq: {c.zinqPrice}
                </span>
                <span className="rounded-md bg-slate-100 px-2.5 py-1 text-slate-600">
                  {c.competitorName}: {c.competitorPrice}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
