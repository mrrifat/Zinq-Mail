"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useState } from "react";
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

export function MarketingNav() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-[#0D1014]/90 text-white backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 font-semibold text-white"
        >
          <img src="/zinq-logo-dark.svg" alt="Zinq Mail" className="h-7 w-auto" />
        </Link>

        <nav className="hidden items-center gap-1 text-sm font-medium md:flex">
          {NAV_LINKS.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/" && pathname?.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-full px-3.5 py-1.5 transition ${
                  item.highlight
                    ? "text-[#E8693A] hover:bg-[#E8693A]/10"
                    : active
                      ? "bg-white/10 text-white"
                      : "text-slate-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <Link
            href="/login"
            prefetch={false}
            className="rounded-full px-3.5 py-1.5 text-sm font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#E8693A] px-4 py-1.5 text-sm font-semibold text-[#11151B] shadow-sm transition hover:brightness-95"
          >
            Get started
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <button
          type="button"
          aria-label="Toggle navigation menu"
          onClick={() => setMobileOpen((v) => !v)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-slate-200 hover:bg-white/10 md:hidden"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-white/10 bg-[#0D1014] px-4 py-4 md:hidden">
          <nav className="flex flex-col space-y-1 text-sm font-medium">
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg px-3 py-2 text-slate-200 hover:bg-white/5"
            >
              Overview
            </Link>
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`rounded-lg px-3 py-2 hover:bg-white/5 ${
                  item.highlight ? "text-[#E8693A]" : "text-slate-200"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 flex flex-col gap-2 border-t border-white/10 pt-4">
            <Link
              href="/login"
              prefetch={false}
              onClick={() => setMobileOpen(false)}
              className="rounded-full border border-white/15 px-4 py-2 text-center text-sm font-medium text-white hover:bg-white/5"
            >
              Sign in to Webmail
            </Link>
            <Link
              href="/signup"
              prefetch={false}
              onClick={() => setMobileOpen(false)}
              className="rounded-full bg-[#E8693A] px-4 py-2 text-center text-sm font-semibold text-[#11151B]"
            >
              Get started
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-white/10 bg-[#0D1014] text-sm text-slate-400">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-12">
          {/* Brand Column */}
          <div className="md:col-span-5">
            <Link href="/" className="inline-block">
              <img src="/zinq-logo-dark.svg" alt="Zinq Mail" className="h-7 w-auto" />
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

            <div className="mt-5 flex flex-wrap gap-2.5 text-xs">
              <Link
                href="/signup"
                prefetch={false}
                className="rounded-full bg-[#E8693A] px-3.5 py-1.5 font-semibold text-[#11151B] hover:brightness-95"
              >
                Start Cloud Trial
              </Link>
              {FREE_MAIL_ENABLED && (
                <Link
                  href="/free"
                  prefetch={false}
                  className="rounded-full border border-white/15 px-3.5 py-1.5 font-medium text-slate-200 hover:bg-white/5"
                >
                  Free @zinqmail.app
                </Link>
              )}
            </div>
          </div>

          {/* Link Columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Product
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link href="/" className="hover:text-white transition">
                    Overview
                  </Link>
                </li>
                <li>
                  <Link href="/pricing" className="hover:text-white transition">
                    Pricing &amp; Calculator
                  </Link>
                </li>
                {FREE_MAIL_ENABLED && (
                  <li>
                    <Link href="/free" prefetch={false} className="hover:text-white transition">
                      Zinq Free (@zinqmail.app)
                    </Link>
                  </li>
                )}
                <li>
                  <Link href="/dns-helper" className="hover:text-white transition">
                    DNS &amp; DKIM Checker
                  </Link>
                </li>
                <li>
                  <Link href="/login" prefetch={false} className="hover:text-white transition">
                    Webmail Sign In
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Compare
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link
                    href="/compare/google-workspace"
                    className="hover:text-white transition"
                  >
                    vs Google Workspace
                  </Link>
                </li>
                <li>
                  <Link
                    href="/compare/microsoft-365"
                    className="hover:text-white transition"
                  >
                    vs Microsoft 365
                  </Link>
                </li>
                <li>
                  <Link
                    href="/compare/proton-mail"
                    className="hover:text-white transition"
                  >
                    vs Proton Mail
                  </Link>
                </li>
                <li>
                  <Link
                    href="/compare/fastmail"
                    className="hover:text-white transition"
                  >
                    vs Fastmail
                  </Link>
                </li>
                <li>
                  <Link href="/compare" className="hover:text-white transition">
                    All Comparisons
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Resources
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link href="/docs" className="hover:text-white transition">
                    Documentation
                  </Link>
                </li>
                <li>
                  <Link href="/blog" className="hover:text-white transition">
                    Blog
                  </Link>
                </li>
                <li>
                  <Link
                    href="/docs/quickstart"
                    className="hover:text-white transition"
                  >
                    Self-Hosting Guide
                  </Link>
                </li>
                <li>
                  <Link
                    href="/docs/domains-dns"
                    className="hover:text-white transition"
                  >
                    DNS Setup Guide
                  </Link>
                </li>
                <li>
                  <Link
                    href="/docs/mail-clients"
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
            <Link href="/terms" className="hover:text-slate-300">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-slate-300">
              Privacy
            </Link>
            <Link href="/refund" className="hover:text-slate-300">
              Refunds
            </Link>
            <Link href="/affiliates" className="hover:text-slate-300">
              Affiliates
            </Link>
            <Link href="/security" className="hover:text-slate-300">
              Security
            </Link>
            <Link href="/sitemap.xml" className="hover:text-slate-300">
              Sitemap
            </Link>
            <Link href="/status" className="inline-flex items-center gap-1.5 hover:text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              System Status
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
