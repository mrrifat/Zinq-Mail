import Link from "next/link";
import React from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { LEGAL_EFFECTIVE_DATE, type LegalBlock, type LegalSection } from "@/lib/legal/content";

const LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g;

function renderInline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const [, label, href] = m;
    out.push(
      href.startsWith("/") ? (
        <Link key={m.index} href={href} className="text-copper-700 underline hover:text-copper-700">
          {label}
        </Link>
      ) : (
        <a key={m.index} href={href} className="text-copper-700 underline hover:text-copper-700">
          {label}
        </a>
      )
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Block({ block }: { block: LegalBlock }) {
  if (typeof block === "string") {
    return <p className="mt-3 text-sm leading-relaxed text-[#5A6370]">{renderInline(block)}</p>;
  }
  if ("list" in block) {
    return (
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#5A6370]">
        {block.list.map((item, i) => (
          <li key={i}>{renderInline(item)}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr>
            {block.table.headers.map((h) => (
              <th key={h} className="border-b border-[#E3E6DE] py-2 pr-4 font-semibold text-[#11151B]">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.table.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="border-b border-[#E3E6DE] py-2 pr-4 align-top text-[#5A6370]">
                  {renderInline(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export async function LegalPage({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: LegalBlock[];
  sections: LegalSection[];
}) {
  const locale = await getLocale();
  const t = await getTranslations("marketing.legal");
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        {locale !== "en" && (
          <p className="mb-6 rounded-2xl border border-[#E3E6DE] bg-white px-4 py-3 text-xs text-[#5A6370]">
            {t("englishOnlyNote")}
          </p>
        )}
        <div dir="ltr" lang="en">
          <h1 className="text-3xl font-bold tracking-tight text-[#11151B] sm:text-4xl">{title}</h1>
          <p className="mt-2 text-xs text-[#5A6370]">Effective date: {LEGAL_EFFECTIVE_DATE}</p>
          {intro.map((b, i) => (
            <Block key={i} block={b} />
          ))}
          {sections.map((s, i) => (
            <section key={s.heading} className="mt-10">
              <h2 className="text-lg font-semibold text-[#11151B]">
                {i + 1}. {s.heading}
              </h2>
              {s.blocks.map((b, j) => (
                <Block key={j} block={b} />
              ))}
            </section>
          ))}
          <p className="mt-12 border-t border-[#E3E6DE] pt-6 text-xs text-[#5A6370]">
            See also: <Link href="/terms" className="underline">Terms of Service</Link> ·{" "}
            <Link href="/privacy" className="underline">Privacy Policy</Link> ·{" "}
            <Link href="/refund" className="underline">Refund Policy</Link> ·{" "}
            <Link href="/pricing" className="underline">Pricing</Link>
          </p>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
