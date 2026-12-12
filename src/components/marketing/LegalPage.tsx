import Link from "next/link";
import React from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { LEGAL_DOCS, LEGAL_EFFECTIVE_DATE, type LegalBlock, type LegalSection } from "@/lib/legal/content";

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
        {block.table.headers.some(Boolean) && (
        <thead>
          <tr>
            {block.table.headers.map((h) => (
              <th key={h} className="border-b border-[#E3E6DE] py-2 pr-4 font-semibold text-[#11151B]">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        )}
        <tbody>
          {block.table.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td
                  key={j}
                  className={`border-b border-[#E3E6DE] py-2 pr-4 align-top ${
                    j === 0 ? "font-medium text-[#11151B]" : "text-[#5A6370]"
                  }`}
                >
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

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function LegalPage({
  title,
  intro,
  sections,
  path,
  summary,
}: {
  title: string;
  intro: LegalBlock[];
  sections: LegalSection[];
  /** This page's path, so the sidebar can mark it. */
  path: string;
  /** Optional plain-words summary shown in a box above the full text. */
  summary?: string[];
}) {
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-6xl px-4 pb-20 pt-12 sm:px-6 sm:pt-16">
        <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-14">
          <aside className="hidden lg:block">
            <nav aria-label="Legal documents" className="sticky top-24">
              <p className="text-xs font-semibold text-[#5A6370]">Legal</p>
              <ul className="mt-3 space-y-0.5 border-l border-[#E3E6DE]">
                {LEGAL_DOCS.map((d) => {
                  const active = d.href === path;
                  return (
                    <li key={d.href}>
                      <Link
                        href={d.href}
                        aria-current={active ? "page" : undefined}
                        className={`-ml-px block border-l py-1.5 pl-4 text-sm ${
                          active
                            ? "border-[#11151B] font-medium text-[#11151B]"
                            : "border-transparent text-[#5A6370] hover:border-[#C9CEC4] hover:text-[#11151B]"
                        }`}
                      >
                        {d.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {sections.length > 3 && (
                <>
                  <p className="mt-8 text-xs font-semibold text-[#5A6370]">On this page</p>
                  <ul className="mt-3 space-y-1.5">
                    {sections.map((s) => (
                      <li key={s.heading}>
                        <a href={`#${slug(s.heading)}`} className="block text-[13px] leading-5 text-[#5A6370] hover:text-[#11151B]">
                          {s.heading}
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </nav>
          </aside>

          <article className="max-w-3xl">
            <nav aria-label="Breadcrumb" className="text-xs text-[#5A6370]">
              <Link href="/legal" className="hover:text-[#11151B]">
                Legal
              </Link>
              <span className="mx-1.5">/</span>
              <span>{title}</span>
            </nav>
            <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-[#11151B] sm:text-4xl">{title}</h1>
            <p className="mt-2 text-xs text-[#5A6370]">Effective {LEGAL_EFFECTIVE_DATE}</p>
            {summary && summary.length > 0 && (
              <div className="mt-6 rounded-lg border border-[#E3E6DE] bg-white p-5">
                <p className="text-sm font-semibold text-[#11151B]">In short</p>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#3D4550]">
                  {summary.map((line, i) => (
                    <li key={i}>{renderInline(line)}</li>
                  ))}
                </ul>
              </div>
            )}
            {intro.map((b, i) => (
              <Block key={i} block={b} />
            ))}
            {sections.map((s, i) => (
              <section key={s.heading} id={slug(s.heading)} className="mt-10 scroll-mt-24">
                <h2 className="text-lg font-semibold text-[#11151B]">
                  <a href={`#${slug(s.heading)}`} className="hover:underline">
                    {i + 1}. {s.heading}
                  </a>
                </h2>
                {s.blocks.map((b, j) => (
                  <Block key={j} block={b} />
                ))}
              </section>
            ))}
            <div className="mt-14 border-t border-[#E3E6DE] pt-6">
              <p className="text-xs font-semibold text-[#5A6370]">Other documents</p>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                {LEGAL_DOCS.filter((d) => d.href !== path).map((d) => (
                  <li key={d.href}>
                    <Link href={d.href} className="text-[#3D4550] underline decoration-[#C9CEC4] underline-offset-2 hover:text-[#11151B]">
                      {d.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </article>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
