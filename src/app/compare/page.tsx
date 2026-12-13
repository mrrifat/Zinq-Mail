import type { Metadata } from "next";
import Link from "next/link";
import React from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { COMPARISONS } from "@/lib/marketing/comparisons";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Compare Zinq Mail With Other Email Hosts",
  description:
    "Compare Zinq Mail's flat team pricing and open-source email hosting with per-user providers like Google Workspace, Microsoft 365, Proton Mail and Fastmail.",
  path: "/compare",
});

export default function CompareIndexPage() {
  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd([["Compare", "/compare"]]) }}
      />
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-[#111827] sm:text-4xl">
          Compare Zinq Mail
        </h1>
        <p className="mt-3 max-w-2xl text-base text-[#4B5563]">
          Detailed feature and cost comparisons against popular business and
          privacy email providers.
        </p>

        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          {COMPARISONS.map((c) => (
            <Link
              key={c.slug}
              href={`/compare/${c.slug}`}
              className="rounded-3xl mk-card bg-white p-6 transition hover:border-[#C94A1E]"
            >
              <h2 className="text-lg font-semibold text-[#111827]">
                {c.headline}
              </h2>
              <p className="mt-2 text-sm text-[#4B5563]">{c.subheadline}</p>
              <div className="mt-4 space-y-1 text-[13px]">
                <div className="font-medium text-[#111827]">
                  Zinq: {c.zinqPrice}
                </div>
                <div className="text-[#6B7280]">
                  {c.competitorName}: {c.competitorPrice}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
