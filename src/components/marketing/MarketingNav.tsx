import Link from "next/link";
import React from "react";

export function MarketingNav() {
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0D1014]/90 text-white backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
        <Link href="/landing" className="flex items-center gap-2.5 font-semibold text-white">
          <img src="/zinq-logo-dark.svg" alt="Zinq Mail" className="h-7 w-auto" />
        </Link>

        <nav className="hidden items-center gap-6 text-sm font-medium text-slate-300 md:flex">
          <Link href="/landing" className="hover:text-white transition">
            Overview
          </Link>
          <Link href="/pricing" className="hover:text-white transition">
            Pricing
          </Link>
          <Link href="/compare" className="hover:text-white transition">
            Compare
          </Link>
          <Link href="/docs" className="hover:text-white transition">
            Docs
          </Link>
          <Link href="/free" className="text-[#C6F24E] hover:brightness-110 transition">
            Free (@zinq.email)
          </Link>
        </nav>

        <div className="flex items-center gap-2.5">
          <Link
            href="/"
            className="rounded-full px-3.5 py-1.5 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="rounded-full bg-[#C6F24E] px-4 py-1.5 text-sm font-semibold text-[#11151B] shadow-sm hover:brightness-95 transition"
          >
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-white/10 bg-[#0D1014] py-12 text-sm text-slate-400">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 sm:grid-cols-4 sm:px-6">
        <div>
          <img src="/zinq-logo-dark.svg" alt="Zinq Mail" className="h-6 w-auto" />
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            Custom-domain cloud email on <span className="text-slate-200">zinqmail.com</span>,
            free personal email on <span className="text-slate-200">zinq.email</span> &amp;{" "}
            <span className="text-slate-200">zinq.im</span>, and open-source AGPL-3.0 self-hosting.
          </p>
        </div>
        <div>
          <div className="font-medium text-white">Platform</div>
          <ul className="mt-2.5 space-y-1.5 text-xs">
            <li><Link href="/landing" className="hover:text-white">Zinq Cloud (zinqmail.com)</Link></li>
            <li><Link href="/pricing" className="hover:text-white">Pricing &amp; Calculator</Link></li>
            <li><Link href="/free" className="hover:text-white">Zinq Free (zinq.email / zinq.im)</Link></li>
            <li><Link href="/dns-helper" className="hover:text-white">DNS &amp; DKIM Helper</Link></li>
          </ul>
        </div>
        <div>
          <div className="font-medium text-white">Compare</div>
          <ul className="mt-2.5 space-y-1.5 text-xs">
            <li><Link href="/compare/google-workspace" className="hover:text-white">vs Google Workspace</Link></li>
            <li><Link href="/compare/microsoft-365" className="hover:text-white">vs Microsoft 365</Link></li>
            <li><Link href="/compare/proton-mail" className="hover:text-white">vs Proton Mail</Link></li>
            <li><Link href="/compare/fastmail" className="hover:text-white">vs Fastmail</Link></li>
          </ul>
        </div>
        <div>
          <div className="font-medium text-white">Documentation</div>
          <ul className="mt-2.5 space-y-1.5 text-xs">
            <li><Link href="/docs" className="hover:text-white">All Docs</Link></li>
            <li><Link href="/docs/self-hosting" className="hover:text-white">Self-Hosting Guide</Link></li>
            <li><Link href="/docs/dns-deliverability" className="hover:text-white">DNS &amp; Deliverability</Link></li>
            <li><Link href="/docs/imap-smtp" className="hover:text-white">IMAP &amp; SMTP Clients</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
