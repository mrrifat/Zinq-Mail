import Link from "next/link";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";

/** Shared layout for the plain-language trust pages (/security, /data-privacy). */

export type InfoBlock = string | { list: string[] };
export interface InfoSection {
  id: string;
  heading: string;
  blocks: InfoBlock[];
}

const LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g;

export function Inline({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const index = m.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const [, label, href] = m;
    const cls = "text-copper-700 underline hover:text-copper-800";
    out.push(
      href.startsWith("/") && !href.startsWith("/.well-known") ? (
        <Link key={index} href={href} className={cls}>
          {label}
        </Link>
      ) : (
        <a key={index} href={href} className={cls}>
          {label}
        </a>
      )
    );
    last = index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export function InfoPage({
  title,
  intro,
  highlights,
  sections,
  footer,
  onThisPageLabel = "On this page",
}: {
  title: string;
  intro: string;
  highlights: { title: string; text: string }[];
  sections: InfoSection[];
  footer: React.ReactNode;
  onThisPageLabel?: string;
}) {
  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827]">
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#4B5563]">{intro}</p>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((h) => (
            <div key={h.title} className="rounded-3xl mk-card bg-white p-5">
              <h2 className="font-semibold text-[#111827]">{h.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#4B5563]">{h.text}</p>
            </div>
          ))}
        </div>

        <div className="mt-16 grid gap-10 lg:grid-cols-[200px_1fr]">
          <nav aria-label={onThisPageLabel} className="hidden lg:block">
            <ul className="sticky top-24 space-y-2 text-sm">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-[#5A6370] hover:text-copper-700">
                    {s.heading}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="max-w-3xl">
            {sections.map((s) => (
              <section key={s.id} id={s.id} className="scroll-mt-24 border-b border-[#E3E6DE] py-8 first:pt-0">
                <h2 className="text-xl font-semibold">{s.heading}</h2>
                {s.blocks.map((b, i) =>
                  typeof b === "string" ? (
                    <p key={i} className="mt-3 text-sm leading-relaxed text-[#5A6370]">
                      <Inline text={b} />
                    </p>
                  ) : (
                    <ul key={i} className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#5A6370]">
                      {b.list.map((item, j) => (
                        <li key={j}>
                          <Inline text={item} />
                        </li>
                      ))}
                    </ul>
                  )
                )}
              </section>
            ))}
            <p className="mt-8 text-sm text-[#5A6370]">{footer}</p>
          </div>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
