"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useEffect, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";

const NAV_LINKS: { href: string; label: string; highlight?: boolean }[] = [
  { href: "/pricing", label: "Pricing" },
  { href: "/compare", label: "Compare" },
  { href: "/docs", label: "Docs" },
  { href: "/blog", label: "Blog" },
  ...(FREE_MAIL_ENABLED
    ? [{ href: "/free", label: "Free @zinqmail.app", highlight: true }]
    : []),
];

/** base: origin to prefix links with, for pages served on other hosts (free domains). */
export function MarketingNav({ base = "" }: { base?: string } = {}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Set by the webmail when someone is signed in (no identity in it): show "Open inbox" instead of "Sign in".
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSignedIn(/(?:^|;\s*)zinq_signed_in=1(?:;|$)/.test(document.cookie));
  }, []);

  return (
    <header className="sticky top-0 z-50 px-3 pt-3 sm:px-6">
      <div className="mk-nav mx-auto max-w-6xl rounded-[26px] text-[#111827]">
        <div className="flex h-14 items-center justify-between pl-5 pr-2.5">
          <Link href={`${base}/`} className="flex items-center gap-2.5 font-semibold">
            <img src={`${base}/zinq-logo.svg`} alt="Zinq Mail" className="h-7 w-auto" />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-1 text-sm font-medium lg:flex">
            {NAV_LINKS.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== "/" && pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={`${base}${item.href}`}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-full px-3.5 py-1.5 transition ${
                    active
                      ? "bg-[#F1F2F4] text-[#111827]"
                      : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-1.5 lg:flex">
            {signedIn ? (
              <Link href={`${base}/login`} prefetch={false} className="mk-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium">
                Open inbox
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
            <Link
              href={`${base}/login`}
              prefetch={false}
              className="rounded-full px-3.5 py-1.5 text-sm font-medium text-[#4B5563] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
            >
              Sign in
            </Link>
            <Link
              href={`${base}/signup`}
              prefetch={false}
              className="mk-btn-primary inline-flex h-9 items-center rounded-full px-4 text-sm font-medium"
            >
              Get started
            </Link>
              </>
            )}
          </div>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#111827] transition hover:bg-[#F3F4F6] lg:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="border-t border-[#E5E7EB] px-3 pb-3 pt-2 lg:hidden">
            <nav aria-label="Main" className="flex flex-col gap-0.5 text-sm font-medium">
              <Link
                href={`${base}/`}
                onClick={() => setMobileOpen(false)}
                className="rounded-2xl px-3 py-2.5 text-[#111827] hover:bg-[#F3F4F6]"
              >
                Overview
              </Link>
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={`${base}${item.href}`}
                  onClick={() => setMobileOpen(false)}
                  className={`rounded-2xl px-3 py-2.5 hover:bg-[#F3F4F6] ${
                    item.highlight ? "text-[#B4481C]" : "text-[#111827]"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            {signedIn ? (
              <div className="mt-2 border-t border-[#E5E7EB] pt-3">
                <Link href={`${base}/login`} prefetch={false} onClick={() => setMobileOpen(false)} className="mk-btn-primary block rounded-full px-4 py-2.5 text-center text-sm font-medium">
                  Open inbox
                </Link>
              </div>
            ) : (
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#E5E7EB] pt-3">
              <Link
                href={`${base}/login`}
                prefetch={false}
                onClick={() => setMobileOpen(false)}
                className="rounded-full border border-[#E5E7EB] px-4 py-2.5 text-center text-sm font-medium text-[#111827] hover:bg-[#F3F4F6]"
              >
                Sign in
              </Link>
              <Link
                href={`${base}/signup`}
                prefetch={false}
                onClick={() => setMobileOpen(false)}
                className="mk-btn-primary rounded-full px-4 py-2.5 text-center text-sm font-medium"
              >
                Get started
              </Link>
            </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

export function MarketingFooter({ base = "" }: { base?: string } = {}) {
  return (
    <footer className="border-t border-white/10 bg-[#0D1014] text-sm text-slate-400">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-12">
          {/* Brand Column */}
          <div className="md:col-span-5">
            <Link href={`${base}/`} className="inline-block">
              <img src={`${base}/zinq-logo-dark.svg`} alt="Zinq Mail" className="h-7 w-auto" />
            </Link>
            <p className="mt-4 max-w-sm text-xs leading-relaxed text-slate-400">
              Business email hosting on{" "}
              <span className="font-medium text-slate-200">zinqmail.com</span>{" "}
              with flat-band pricing
              {FREE_MAIL_ENABLED && (
                <>
                  , free personal addresses on{" "}
                  <span className="font-medium text-slate-200">zinqmail.app</span>
                </>
              )}
              , and an open-source self-hosted edition.
            </p>
          </div>

          {/* Link Columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <div className="text-[13px] font-medium text-white">
                Product
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link href={`${base}/`} className="hover:text-white transition">
                    Overview
                  </Link>
                </li>
                <li>
                  <Link href={`${base}/pricing`} className="hover:text-white transition">
                    Pricing &amp; Calculator
                  </Link>
                </li>
                {FREE_MAIL_ENABLED && (
                  <li>
                    <Link href={`${base}/free`} prefetch={false} className="hover:text-white transition">
                      Zinq Free (@zinqmail.app)
                    </Link>
                  </li>
                )}
                <li>
                  <Link href={`${base}/dns-helper`} className="hover:text-white transition">
                    DNS &amp; DKIM Checker
                  </Link>
                </li>
                <li>
                  <Link href={`${base}/login`} prefetch={false} className="hover:text-white transition">
                    Webmail Sign In
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="text-[13px] font-medium text-white">
                Compare
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link
                    href={`${base}/compare/google-workspace`}
                    className="hover:text-white transition"
                  >
                    vs Google Workspace
                  </Link>
                </li>
                <li>
                  <Link
                    href={`${base}/compare/microsoft-365`}
                    className="hover:text-white transition"
                  >
                    vs Microsoft 365
                  </Link>
                </li>
                <li>
                  <Link
                    href={`${base}/compare/proton-mail`}
                    className="hover:text-white transition"
                  >
                    vs Proton Mail
                  </Link>
                </li>
                <li>
                  <Link
                    href={`${base}/compare/fastmail`}
                    className="hover:text-white transition"
                  >
                    vs Fastmail
                  </Link>
                </li>
                <li>
                  <Link href={`${base}/compare`} className="hover:text-white transition">
                    All Comparisons
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="text-[13px] font-medium text-white">
                Resources
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link href={`${base}/docs`} className="hover:text-white transition">
                    Documentation
                  </Link>
                </li>
                <li>
                  <Link href={`${base}/blog`} className="hover:text-white transition">
                    Blog
                  </Link>
                </li>
                <li>
                  <Link
                    href={`${base}/docs/quickstart`}
                    className="hover:text-white transition"
                  >
                    Self-Hosting Guide
                  </Link>
                </li>
                <li>
                  <Link
                    href={`${base}/docs/domains-dns`}
                    className="hover:text-white transition"
                  >
                    DNS Setup Guide
                  </Link>
                </li>
                <li>
                  <Link
                    href={`${base}/docs/mail-clients`}
                    className="hover:text-white transition"
                  >
                    Mail App Setup
                  </Link>
                </li>
                <li>
                  <a
                    href="https://github.com/mrrifat/Zinq-Mail"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-white transition"
                  >
                    GitHub (AGPL-3.0)
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Bottom Legal & Domain Strip */}
        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-7 text-xs text-slate-500 sm:flex-row sm:items-center">
          <div>
            © {new Date().getFullYear()} Zinq Mail · zinqmail.com ·{" "}
            <a href="mailto:support@zinqmail.com" className="hover:text-slate-300">
              support@zinqmail.com
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href={`${base}/terms`} className="hover:text-slate-300">
              Terms
            </Link>
            <Link href={`${base}/privacy`} className="hover:text-slate-300">
              Privacy
            </Link>
            <Link href={`${base}/data-privacy`} className="hover:text-slate-300">
              Your data
            </Link>
            <Link href={`${base}/refund`} className="hover:text-slate-300">
              Refunds
            </Link>
            <Link href={`${base}/affiliates`} className="hover:text-slate-300">
              Affiliates
            </Link>
            <Link href={`${base}/security`} className="hover:text-slate-300">
              Security
            </Link>
            <Link href={`${base}/sitemap.xml`} className="hover:text-slate-300">
              Sitemap
            </Link>
            <Link href={`${base}/status`} className="inline-flex items-center gap-1.5 hover:text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              System Status
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
