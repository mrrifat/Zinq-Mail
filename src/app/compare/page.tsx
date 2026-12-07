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
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight text-[#11151B] sm:text-4xl">
          Compare Zinq Mail
        </h1>
        <p className="mt-3 max-w-2xl text-base text-[#5A6370]">
          Detailed feature and cost comparisons against popular business and
          privacy email providers.
        </p>

        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          {COMPARISONS.map((c) => (
            <Link
              key={c.slug}
              href={`/compare/${c.slug}`}
              className="rounded-2xl border border-[#E3E6DE] bg-white p-6 transition hover:border-copper-300 hover:shadow-sm"
            >
              <h2 className="text-lg font-semibold text-[#11151B]">
                {c.headline}
              </h2>
              <p className="mt-2 text-sm text-[#5A6370]">{c.subheadline}</p>
              <div className="mt-4 flex flex-wrap gap-3 text-xs">
                <span className="rounded-md bg-[#FDF1EB] px-2.5 py-1 font-medium text-[#B4481C]">
                  Zinq: {c.zinqPrice}
                </span>
                <span className="rounded-md bg-[#F7F8F4] px-2.5 py-1 text-[#5A6370]">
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
