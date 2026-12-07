"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Info,
  Lightbulb,
  Menu,
  Moon,
  Search,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import {
  DOC_CATEGORIES,
  DOC_PAGES,
  type DocCodeBlock,
  type DocEndpoint,
  type DocPage,
} from "@/lib/docs/content";
import { applyZinqTheme } from "@/lib/themes";

function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-[#EEF1EA] hover:bg-white/10 transition cursor-pointer"
      aria-label="Copy code"
    >
      {copied ? (
        <>
          <Check className="w-3 h-3 text-[#E8693A]" />
          Copied
        </>
      ) : (
        <>
          <Copy className="w-3 h-3" />
          Copy
        </>
      )}
    </button>
  );
}

function TabbedCodeBlock({ block }: { block: DocCodeBlock }) {
  const [tabIdx, setTabIdx] = useState(0);
  const current = block.tabs[tabIdx] || block.tabs[0];
  if (!current) return null;

  return (
    <div className="rounded-[10px] border border-[#262E38] bg-[#11151B] overflow-hidden">
      <div className="px-3.5 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          {block.filename && (
            <span className="font-mono text-[#9AA3AE] mr-2">
              {block.filename}
            </span>
          )}
          {block.tabs.length > 1 &&
            block.tabs.map((t, idx) => (
              <button
                key={t.label}
                type="button"
                onClick={() => setTabIdx(idx)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer ${
                  idx === tabIdx
                    ? "bg-[#E8693A] text-[#11151B] font-semibold"
                    : "text-[#9AA3AE] hover:text-[#EEF1EA]"
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>
        <CopyCodeButton code={current.code} />
      </div>
      <pre className="p-4 overflow-x-auto text-xs font-mono leading-6 text-[#EEF1EA]">
        <code>{current.code}</code>
      </pre>
    </div>
  );
}

const METHOD_STYLES: Record<DocEndpoint["method"], string> = {
  GET: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  POST: "bg-[#E8693A]/35 text-[#11151B] dark:text-[#E8693A] border-[#B4481C]/30",
  PUT: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
  PATCH: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
  DELETE: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30",
};

function EndpointCard({ endpoint }: { endpoint: DocEndpoint }) {
  return (
    <div className="rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] overflow-hidden">
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E6DE] dark:border-[#262E38] bg-[#F7F8F4]/70 dark:bg-[#1B222B]/70">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`px-2 py-0.5 rounded border font-mono text-[11px] font-bold ${METHOD_STYLES[endpoint.method]}`}
          >
            {endpoint.method}
          </span>
          <code className="text-xs font-mono font-semibold text-[#11151B] dark:text-[#EEF1EA] truncate">
            {endpoint.path}
          </code>
        </div>
        <span className="rounded-full border border-[#E3E6DE] dark:border-[#262E38] px-2.5 py-0.5 text-[10px] font-medium text-[#5A6370] dark:text-[#9AA3AE]">
          {endpoint.auth}
        </span>
      </div>
      <div className="p-4 space-y-3">
        <p className="text-xs text-[#5A6370] dark:text-[#B4BDC8] leading-relaxed">
          {endpoint.summary}
        </p>

        {endpoint.params && endpoint.params.length > 0 && (
          <div className="border-t border-[#E3E6DE] dark:border-[#262E38] pt-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6370] dark:text-[#9AA3AE]">
              Body parameters
            </div>
            <div className="divide-y divide-[#E3E6DE] dark:divide-[#262E38]">
              {endpoint.params.map((p) => (
                <div
                  key={p.name}
                  className="py-1.5 flex flex-wrap items-baseline gap-2 text-xs"
                >
                  <code className="font-mono font-semibold">{p.name}</code>
                  <span className="font-mono text-[11px] text-[#B4481C] dark:text-[#E8693A]">
                    {p.type}
                  </span>
                  {p.required && (
                    <span className="text-[10px] font-semibold text-red-600 dark:text-red-400">
                      required
                    </span>
                  )}
                  <span className="text-[#5A6370] dark:text-[#9AA3AE]">
                    — {p.desc}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {endpoint.responseExample && (
          <div className="rounded-lg bg-[#11151B] p-3 text-[11px] font-mono text-[#EEF1EA] overflow-x-auto">
            <pre>
              <code>{endpoint.responseExample}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

export function DocsShell({
  page,
  isHome = false,
}: {
  page: DocPage;
  isHome?: boolean;
}) {
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeId, setActiveId] = useState<string>(
    page.sections[0]?.id || ""
  );
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("zinq_theme_id") === "zinq-dark";
  });

  useEffect(() => {
    applyZinqTheme(isDark ? "zinq-dark" : "zinq-light");
  }, [isDark]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const ids = page.sections.map((s) => s.id);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id);
          }
        }
      },
      { rootMargin: "-90px 0px -65% 0px", threshold: 0.05 }
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [page]);

  const currentIdx = DOC_PAGES.findIndex((p) => p.slug === page.slug);
  const prevPage = currentIdx > 0 ? DOC_PAGES[currentIdx - 1] : null;
  const nextPage =
    currentIdx >= 0 && currentIdx < DOC_PAGES.length - 1
      ? DOC_PAGES[currentIdx + 1]
      : null;

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return DOC_PAGES;
    return DOC_PAGES.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.sections.some(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            (s.paragraphs || []).some((para) =>
              para.toLowerCase().includes(q)
            ) ||
            (s.endpoints || []).some((ep) =>
              ep.path.toLowerCase().includes(q)
            )
        )
    );
  }, [searchQuery]);

  const sidebarNav = (
    <nav aria-label="Documentation navigation" className="space-y-6">
      {DOC_CATEGORIES.map((cat) => {
        const items = DOC_PAGES.filter((p) => p.category === cat);
        if (items.length === 0) return null;
        return (
          <div key={cat}>
            <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5A6370] dark:text-[#9AA3AE]">
              {cat}
            </div>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active = item.slug === page.slug;
                return (
                  <li key={item.slug}>
                    <Link
                      href={`/docs/${item.slug}`}
                      onClick={() => setMobileNavOpen(false)}
                      className={`block px-3 py-2 rounded-[10px] text-sm transition ${
                        active
                          ? "bg-[#E8693A] text-[#11151B] font-semibold"
                          : "text-[#11151B] dark:text-[#EEF1EA] hover:bg-black/5 dark:hover:bg-white/5"
                      }`}
                    >
                      {item.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F7F8F4] dark:bg-[#0D1014] text-[#11151B] dark:text-[#EEF1EA] flex flex-col">
      {/* Top Sticky Navbar */}
      <header className="sticky top-0 z-40 h-16 border-b border-[#E3E6DE] dark:border-[#262E38] bg-[#F7F8F4]/95 dark:bg-[#0D1014]/95 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="lg:hidden p-2 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38]"
              aria-label="Toggle docs menu"
            >
              {mobileNavOpen ? (
                <X className="w-4 h-4" />
              ) : (
                <Menu className="w-4 h-4" />
              )}
            </button>
            <Link href="/docs" className="flex items-center gap-2.5">
              <span className="h-8 w-8 rounded-[8px] bg-[#E8693A] text-[#11151B] font-[family-name:var(--font-display)] font-bold text-base flex items-center justify-center">
                Z
              </span>
              <span className="font-[family-name:var(--font-display)] font-bold text-base tracking-[-0.02em]">
                zinq mail
              </span>
            </Link>
            <span className="rounded-md border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] px-2 py-0.5 text-[11px] font-medium text-[#B4481C] dark:text-[#E8693A]">
              Docs
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="h-9 px-3 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] text-xs text-[#5A6370] dark:text-[#9AA3AE] flex items-center gap-2.5 hover:border-[#11151B]/30 dark:hover:border-white/25 transition cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search docs &amp; API</span>
              <kbd className="hidden md:inline-block rounded border border-[#E3E6DE] dark:border-[#262E38] px-1.5 py-0.5 font-mono text-[10px]">
                ⌘K
              </kbd>
            </button>

            <a
              href="https://github.com/mrrifat/Zinq-Mail"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex h-9 px-3 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] text-xs font-medium items-center hover:opacity-85"
            >
              GitHub
            </a>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              className="h-9 w-9 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] flex items-center justify-center hover:opacity-85 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-[#E8693A]" />
              ) : (
                <Moon className="w-4 h-4 text-[#11151B]" />
              )}
            </button>

            <Link
              href="/"
              className="h-9 px-3.5 rounded-[10px] bg-[#E8693A] text-[#11151B] text-xs font-semibold inline-flex items-center hover:bg-[#D2582B] transition"
            >
              Open Webmail
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="lg:hidden border-b border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] px-4 py-5">
          {sidebarNav}
        </div>
      )}

      {/* 3-Column Documentation Layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_210px] gap-10">
        {/* Left Sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-24">{sidebarNav}</div>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 max-w-3xl">
          {isHome && (
            <div
              style={{
                backgroundImage:
                  "radial-gradient(rgba(232, 105, 58,0.16) 1px, transparent 1px)",
                backgroundSize: "16px 16px",
              }}
              className="mb-8 rounded-[16px] bg-[#11151B] text-[#EEF1EA] p-6 sm:p-8 border border-[#262E38]"
            >
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E8693A]/15 px-3 py-1 text-xs font-medium text-[#E8693A] mb-3">
                <BookOpen className="w-3.5 h-3.5" />
                Zinq Mail Developer &amp; Operator Docs
              </div>
              <h1 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold tracking-[-0.02em]">
                Business email without the per-seat tax
              </h1>
              <p className="mt-2 text-sm text-[#9AA3AE] max-w-xl leading-relaxed">
                Deploy self-hosted infrastructure, configure DNS deliverability,
                connect IMAP/SMTP clients, and integrate with the Zinq Mail REST
                API.
              </p>
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    title: "Onboard on zinqmail.com",
                    desc: "Create org workspace, connect domain, invite team",
                    href: "/docs/zinqmail-onboarding",
                  },
                  {
                    title: "Production & Docker",
                    desc: "Docker Compose, Caddy TLS, firewall ports",
                    href: "/docs/docker-production",
                  },
                  {
                    title: "Domains & DNS",
                    desc: "MX, strict SPF, 2048-bit DKIM, DMARC, MTA-STS",
                    href: "/docs/domains-dns",
                  },
                  {
                    title: "REST API Reference",
                    desc: "Preferences, mail rules, sender lists, .mbox export",
                    href: "/docs/messages-settings-api",
                  },
                ].map((card) => (
                  <Link
                    key={card.href}
                    href={card.href}
                    className="rounded-[10px] border border-white/10 bg-[#1B222B]/85 p-3.5 hover:border-[#E8693A]/60 transition"
                  >
                    <div className="text-xs font-semibold text-[#EEF1EA] flex items-center justify-between">
                      {card.title}
                      <ArrowRight className="w-3.5 h-3.5 text-[#E8693A]" />
                    </div>
                    <div className="mt-1 text-[11px] text-[#9AA3AE]">
                      {card.desc}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Breadcrumb & Page Header */}
          <div className="mb-8 pb-6 border-b border-[#E3E6DE] dark:border-[#262E38]">
            <div className="flex items-center gap-2 text-xs font-medium text-[#B4481C] dark:text-[#E8693A] mb-2">
              <span>{page.category}</span>
              <span className="text-[#5A6370] dark:text-[#9AA3AE]">·</span>
              <span className="text-[#5A6370] dark:text-[#9AA3AE]">
                {page.readTime}
              </span>
            </div>
            <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold tracking-[-0.02em]">
              {page.title}
            </h2>
            <p className="mt-2 text-base text-[#5A6370] dark:text-[#9AA3AE] leading-relaxed">
              {page.description}
            </p>
          </div>

          {/* Sections */}
          <article className="space-y-10">
            {page.sections.map((sec) => (
              <section
                key={sec.id}
                id={sec.id}
                className="scroll-mt-24 space-y-4"
              >
                <h3 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.015em]">
                  {sec.title}
                </h3>

                {sec.paragraphs?.map((p, idx) => (
                  <p
                    key={idx}
                    className="text-[15px] leading-7 text-[#11151B]/90 dark:text-[#EEF1EA]/90"
                  >
                    {p}
                  </p>
                ))}

                {sec.bullets && (
                  <ul className="space-y-2 pl-5 list-disc text-[15px] leading-7 text-[#11151B]/90 dark:text-[#EEF1EA]/90">
                    {sec.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}

                {sec.steps && (
                  <ol className="space-y-4">
                    {sec.steps.map((st, idx) => (
                      <li
                        key={idx}
                        className="rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] p-4 space-y-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="h-6 w-6 rounded-full bg-[#E8693A] text-[#11151B] font-mono text-xs font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="text-sm font-semibold">
                            {st.title}
                          </span>
                        </div>
                        <p className="text-xs text-[#5A6370] dark:text-[#9AA3AE] leading-relaxed">
                          {st.body}
                        </p>
                        {st.code && (
                          <div className="rounded-lg bg-[#11151B] p-3 flex items-center justify-between gap-2">
                            <pre className="text-xs font-mono text-[#EEF1EA] overflow-x-auto">
                              <code>{st.code}</code>
                            </pre>
                            <CopyCodeButton code={st.code} />
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                )}

                {sec.endpoints && (
                  <div className="space-y-3">
                    {sec.endpoints.map((ep) => (
                      <EndpointCard
                        key={`${ep.method}-${ep.path}`}
                        endpoint={ep}
                      />
                    ))}
                  </div>
                )}

                {sec.table && (
                  <div className="overflow-x-auto rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E3E6DE] dark:border-[#262E38] bg-[#F7F8F4] dark:bg-[#1B222B]">
                          {sec.table.headers.map((h) => (
                            <th
                              key={h}
                              className="px-3.5 py-2.5 font-semibold text-[#11151B] dark:text-[#EEF1EA]"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E3E6DE] dark:divide-[#262E38]">
                        {sec.table.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className={`px-3.5 py-2.5 align-top ${
                                  cIdx < row.length - 1
                                    ? "font-mono text-[#11151B] dark:text-[#EEF1EA]"
                                    : "text-[#5A6370] dark:text-[#9AA3AE]"
                                }`}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {sec.code && <TabbedCodeBlock block={sec.code} />}

                {sec.callout && (
                  <div
                    className={`rounded-[10px] border p-4 flex gap-3 ${
                      sec.callout.variant === "warning"
                        ? "border-amber-300 bg-amber-50/70 dark:border-amber-700/60 dark:bg-amber-950/30"
                        : sec.callout.variant === "tip"
                          ? "border-[#E8693A] bg-[#EFF8D8] dark:border-[#E8693A]/40 dark:bg-[#E8693A]/10"
                          : "border-[#E3E6DE] bg-white dark:border-[#262E38] dark:bg-[#161B21]"
                    }`}
                  >
                    {sec.callout.variant === "warning" ? (
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    ) : sec.callout.variant === "tip" ? (
                      <Lightbulb className="w-4 h-4 text-[#B4481C] dark:text-[#E8693A] shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 text-[#5A6370] dark:text-[#9AA3AE] shrink-0 mt-0.5" />
                    )}
                    <div className="text-xs leading-relaxed">
                      <div className="font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                        {sec.callout.title}
                      </div>
                      <div className="mt-0.5 text-[#5A6370] dark:text-[#B4BDC8]">
                        {sec.callout.body}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            ))}
          </article>

          {/* Prev / Next Footer Pagination */}
          <div className="mt-12 pt-6 border-t border-[#E3E6DE] dark:border-[#262E38] grid grid-cols-1 sm:grid-cols-2 gap-4">
            {prevPage ? (
              <Link
                href={`/docs/${prevPage.slug}`}
                className="rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] p-4 hover:border-[#11151B]/30 dark:hover:border-white/25 transition"
              >
                <div className="text-[11px] text-[#5A6370] dark:text-[#9AA3AE] flex items-center gap-1">
                  <ArrowLeft className="w-3 h-3" />
                  Previous
                </div>
                <div className="mt-1 text-sm font-semibold">{prevPage.title}</div>
              </Link>
            ) : (
              <div />
            )}
            {nextPage && (
              <Link
                href={`/docs/${nextPage.slug}`}
                className="rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] p-4 text-right hover:border-[#11151B]/30 dark:hover:border-white/25 transition"
              >
                <div className="text-[11px] text-[#5A6370] dark:text-[#9AA3AE] inline-flex items-center gap-1">
                  Next
                  <ArrowRight className="w-3 h-3" />
                </div>
                <div className="mt-1 text-sm font-semibold">{nextPage.title}</div>
              </Link>
            )}
          </div>

          {isHome && (
            <section className="mt-10 rounded-[14px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                  {
                    title: "No per-seat tax",
                    body: "Add 50 mailboxes on your domain for the same flat price, or self-host free under AGPL-3.0.",
                  },
                  {
                    title: "Complete mail stack",
                    body: "Webmail, Admin Console, SMTP (25/587/465), IMAP4rev1/2 IDLE, and 7-record DNS verification.",
                  },
                  {
                    title: "Built-in compliance",
                    body: "TOTP 2FA, SSRF & attachment guards, bounce suppression, Legal Hold, and .mbox export.",
                  },
                ].map((feat) => (
                  <div key={feat.title} className="space-y-1">
                    <div className="text-xs font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                      {feat.title}
                    </div>
                    <p className="text-xs text-[#5A6370] dark:text-[#9AA3AE] leading-relaxed">
                      {feat.body}
                    </p>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-[#E3E6DE] dark:border-[#262E38] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="text-[#5A6370] dark:text-[#9AA3AE]">
                  Open source under <strong className="text-[#11151B] dark:text-[#EEF1EA]">AGPL-3.0</strong> · Maintained by contributors on GitHub.
                </div>
                <div className="flex items-center gap-3">
                  <a
                    href="https://github.com/mrrifat/Zinq-Mail"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#B4481C] dark:text-[#E8693A] hover:underline"
                  >
                    Contributors &amp; Source
                  </a>
                  <a
                    href="https://github.com/sponsors/mrrifat"
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-[#E3E6DE] dark:border-[#262E38] px-3 py-1.5 font-medium hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    Sponsor project
                  </a>
                </div>
              </div>
            </section>
          )}
        </main>

        {/* Right "On this page" Scrollspy TOC */}
        <aside className="hidden xl:block">
          <div className="sticky top-24 space-y-6">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6370] dark:text-[#9AA3AE] mb-2.5">
                On this page
              </div>
              <ul className="space-y-1.5 border-l border-[#E3E6DE] dark:border-[#262E38]">
                {page.sections.map((sec) => {
                  const active = activeId === sec.id;
                  return (
                    <li key={sec.id}>
                      <a
                        href={`#${sec.id}`}
                        className={`block pl-3 py-0.5 text-xs -ml-px border-l-2 transition ${
                          active
                            ? "border-[#B4481C] dark:border-[#E8693A] text-[#B4481C] dark:text-[#E8693A] font-semibold"
                            : "border-transparent text-[#5A6370] dark:text-[#9AA3AE] hover:text-[#11151B] dark:hover:text-[#EEF1EA]"
                        }`}
                      >
                        {sec.title}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Terminal className="w-3.5 h-3.5 text-[#B4481C] dark:text-[#E8693A]" />
                Need DNS help?
              </div>
              <p className="text-[11px] text-[#5A6370] dark:text-[#9AA3AE] leading-relaxed">
                Check live MX, SPF, DKIM, and DMARC records with our DNS helper.
              </p>
              <Link
                href="/dns-helper"
                className="inline-block text-xs font-semibold text-[#B4481C] dark:text-[#E8693A] hover:underline"
              >
                Open DNS helper →
              </Link>
            </div>
          </div>
        </aside>
      </div>

      {/* Cmd+K Search Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-start justify-center pt-20 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-[16px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#E3E6DE] dark:border-[#262E38]">
              <Search className="w-4 h-4 text-[#5A6370] dark:text-[#9AA3AE]" />
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guides, env vars, or API endpoints..."
                className="flex-1 bg-transparent text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-xs text-[#5A6370] dark:text-[#9AA3AE]"
              >
                Esc
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#E3E6DE] dark:divide-[#262E38]">
              {searchResults.map((res) => (
                <button
                  key={res.slug}
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchQuery("");
                    router.push(`/docs/${res.slug}`);
                  }}
                  className="w-full text-left px-4 py-3 hover:bg-[#F7F8F4] dark:hover:bg-[#1B222B] transition cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-[#B4481C] dark:text-[#E8693A]">
                    {res.category}
                  </div>
                  <div className="text-sm font-semibold">{res.title}</div>
                  <div className="text-xs text-[#5A6370] dark:text-[#9AA3AE] line-clamp-1">
                    {res.description}
                  </div>
                </button>
              ))}
              {searchResults.length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-[#5A6370] dark:text-[#9AA3AE]">
                  No documentation matches &quot;{searchQuery}&quot;.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
