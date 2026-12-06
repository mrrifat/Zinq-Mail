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
  X,
} from "lucide-react";
import {
  DOC_CATEGORIES,
  DOC_PAGES,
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
          <Check className="w-3 h-3 text-[#C6F24E]" />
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

  // Cmd+K / Ctrl+K shortcut for docs search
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

  // Scrollspy for right "On this page" TOC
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
            s.paragraphs.some((para) => para.toLowerCase().includes(q))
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
                          ? "bg-[#C6F24E] text-[#11151B] font-semibold"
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
              <span className="h-8 w-8 rounded-[8px] bg-[#C6F24E] text-[#11151B] font-[family-name:var(--font-display)] font-bold text-base flex items-center justify-center">
                Z
              </span>
              <span className="font-[family-name:var(--font-display)] font-bold text-base tracking-[-0.02em]">
                zinq mail
              </span>
            </Link>
            <span className="rounded-md border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] px-2 py-0.5 text-[11px] font-medium text-[#3F6E0A] dark:text-[#C6F24E]">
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
              <span className="hidden sm:inline">Search documentation</span>
              <kbd className="hidden md:inline-block rounded border border-[#E3E6DE] dark:border-[#262E38] px-1.5 py-0.5 font-mono text-[10px]">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              className="h-9 w-9 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] flex items-center justify-center hover:opacity-85 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-[#C6F24E]" />
              ) : (
                <Moon className="w-4 h-4 text-[#11151B]" />
              )}
            </button>

            <Link
              href="/"
              className="h-9 px-3.5 rounded-[10px] bg-[#C6F24E] text-[#11151B] text-xs font-semibold inline-flex items-center hover:bg-[#b6e33b] transition"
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
                  "radial-gradient(rgba(198,242,78,0.16) 1px, transparent 1px)",
                backgroundSize: "16px 16px",
              }}
              className="mb-8 rounded-[16px] bg-[#11151B] text-[#EEF1EA] p-6 sm:p-8 border border-[#262E38]"
            >
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#C6F24E]/15 px-3 py-1 text-xs font-medium text-[#C6F24E] mb-3">
                <BookOpen className="w-3.5 h-3.5" />
                Zinq Mail documentation
              </div>
              <h1 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold tracking-[-0.02em]">
                Business email without the per-seat tax
              </h1>
              <p className="mt-2 text-sm text-[#9AA3AE] max-w-xl leading-relaxed">
                Everything you need to self-host Zinq Mail, configure DNS and
                deliverability, connect IMAP/SMTP clients, and manage workspaces.
              </p>
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    title: "Domains & DNS",
                    desc: "MX, SPF, DKIM, DMARC, MTA-STS",
                    href: "/docs/domains-dns",
                  },
                  {
                    title: "Mail clients",
                    desc: "IMAP 993, SMTP 587, .mobileconfig",
                    href: "/docs/mail-clients",
                  },
                  {
                    title: "Self-hosting",
                    desc: "SQLite, Mailgun relay, editions",
                    href: "/docs/self-hosting",
                  },
                ].map((card) => (
                  <Link
                    key={card.href}
                    href={card.href}
                    className="rounded-[10px] border border-white/10 bg-[#1B222B]/80 p-3.5 hover:border-[#C6F24E]/60 transition"
                  >
                    <div className="text-xs font-semibold text-[#EEF1EA]">
                      {card.title}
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
            <div className="flex items-center gap-2 text-xs font-medium text-[#3F6E0A] dark:text-[#C6F24E] mb-2">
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
              <section key={sec.id} id={sec.id} className="scroll-mt-24 space-y-4">
                <h3 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.015em]">
                  {sec.title}
                </h3>

                {sec.paragraphs.map((p, idx) => (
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

                {sec.code && (
                  <div className="rounded-[10px] border border-[#262E38] bg-[#11151B] overflow-hidden">
                    <div className="px-4 py-2 border-b border-white/10 flex items-center justify-between text-xs text-[#9AA3AE]">
                      <span className="font-mono">
                        {sec.code.filename || sec.code.language}
                      </span>
                      <CopyCodeButton code={sec.code.code} />
                    </div>
                    <pre className="p-4 overflow-x-auto text-xs font-mono leading-6 text-[#EEF1EA]">
                      <code>{sec.code.code}</code>
                    </pre>
                  </div>
                )}

                {sec.callout && (
                  <div
                    className={`rounded-[10px] border p-4 flex gap-3 ${
                      sec.callout.variant === "warning"
                        ? "border-amber-300 bg-amber-50/70 dark:border-amber-700/60 dark:bg-amber-950/30"
                        : sec.callout.variant === "tip"
                          ? "border-[#C6F24E] bg-[#EFF8D8] dark:border-[#C6F24E]/40 dark:bg-[#C6F24E]/10"
                          : "border-[#E3E6DE] bg-white dark:border-[#262E38] dark:bg-[#161B21]"
                    }`}
                  >
                    {sec.callout.variant === "warning" ? (
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    ) : sec.callout.variant === "tip" ? (
                      <Lightbulb className="w-4 h-4 text-[#3F6E0A] dark:text-[#C6F24E] shrink-0 mt-0.5" />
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
        </main>

        {/* Right "On this page" Scrollspy TOC */}
        <aside className="hidden xl:block">
          <div className="sticky top-24">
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
                          ? "border-[#3F6E0A] dark:border-[#C6F24E] text-[#3F6E0A] dark:text-[#C6F24E] font-semibold"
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
                placeholder="Search Zinq Mail docs..."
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
                  <div className="text-[11px] font-medium text-[#3F6E0A] dark:text-[#C6F24E]">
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
