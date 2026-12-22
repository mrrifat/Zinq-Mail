"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { ArrowRight, Globe, Menu, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { LOCALE_COOKIE, LOCALES, type Locale } from "@/i18n/locales";
import { isLegalPath, localePath, stripLocalePrefix } from "@/lib/marketing/i18n";

function LanguageSwitcher({ base = "" }: { base?: string }) {
  const locale = useLocale() as Locale;
  const t = useTranslations("marketing.footer");
  const pathname = usePathname() || "/";
  const router = useRouter();

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value as Locale;
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
    const { pathname: stripped } = stripLocalePrefix(pathname);
    // Keep legal pages on their English URL, just update the cookie so the notice matches.
    if (isLegalPath(stripped)) {
      router.refresh();
      return;
    }
    const target = `${base}${localePath(stripped, next)}`;
    window.location.href = target;
  }

  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
      <Globe className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
      <span className="sr-only">{t("languageLabel")}</span>
      <select
        value={locale}
        onChange={onChange}
        aria-label={t("languageLabel")}
        className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-200 outline-none transition hover:border-white/30 focus:border-[#E8693A] cursor-pointer"
      >
        {LOCALES.map((l) => (
          <option key={l.code} value={l.code} className="bg-[#0D1014] text-slate-200">
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** base: origin to prefix links with, for pages served on other hosts (free domains). */
export function MarketingNav({ base = "" }: { base?: string } = {}) {
  const rawPathname = usePathname() || "/";
  const locale = useLocale() as Locale;
  const t = useTranslations("marketing.nav");
  const { pathname } = stripLocalePrefix(rawPathname);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Set by the webmail when someone is signed in (no identity in it): show "Open inbox" instead of "Sign in".
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSignedIn(/(?:^|;\s*)zinq_signed_in=1(?:;|$)/.test(document.cookie));
  }, []);

  const lp = (p: string) => `${base}${localePath(p, locale)}`;
  const navLinks: { href: string; label: string; highlight?: boolean }[] = [
    { href: "/pricing", label: t("pricing") },
    { href: "/compare", label: t("compare") },
    { href: "/docs", label: t("docs") },
    { href: "/blog", label: t("blog") },
    ...(FREE_MAIL_ENABLED
      ? [{ href: "/free", label: t("free"), highlight: true }]
      : []),
  ];

  return (
    <header className="sticky top-0 z-50 px-3 pt-3 sm:px-6">
      <div className="mk-nav mx-auto max-w-6xl rounded-[26px] text-[#111827]">
        <div className="flex h-14 items-center justify-between pl-5 pr-2.5">
          <Link href={lp("/")} className="flex items-center gap-2.5 font-semibold">
            <img src={`${base}/zinq-logo.svg`} alt="Zinq Mail" className="h-7 w-auto" />
          </Link>

          <nav aria-label={t("mainLabel")} className="hidden items-center gap-1 text-sm font-medium lg:flex">
            {navLinks.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== "/" && pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={lp(item.href)}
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
                {t("openInbox")}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href={`${base}/login`}
                  prefetch={false}
                  className="rounded-full px-3.5 py-1.5 text-sm font-medium text-[#4B5563] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
                >
                  {t("signIn")}
                </Link>
                <Link
                  href={lp("/signup")}
                  prefetch={false}
                  className="mk-btn-primary inline-flex h-9 items-center rounded-full px-4 text-sm font-medium"
                >
                  {t("getStarted")}
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            aria-label={t("toggleMenu")}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#111827] transition hover:bg-[#F3F4F6] lg:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="border-t border-[#E5E7EB] px-3 pb-3 pt-2 lg:hidden">
            <nav aria-label={t("mainLabel")} className="flex flex-col gap-0.5 text-sm font-medium">
              <Link
                href={lp("/")}
                onClick={() => setMobileOpen(false)}
                className="rounded-2xl px-3 py-2.5 text-[#111827] hover:bg-[#F3F4F6]"
              >
                {t("overview")}
              </Link>
              {navLinks.map((item) => (
                <Link
                  key={item.href}
                  href={lp(item.href)}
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
                  {t("openInbox")}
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
                  {t("signIn")}
                </Link>
                <Link
                  href={lp("/signup")}
                  prefetch={false}
                  onClick={() => setMobileOpen(false)}
                  className="mk-btn-primary rounded-full px-4 py-2.5 text-center text-sm font-medium"
                >
                  {t("getStarted")}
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
  const locale = useLocale() as Locale;
  const t = useTranslations("marketing.footer");
  const lp = (p: string) => `${base}${localePath(p, locale)}`;

  return (
    <footer className="border-t border-white/10 bg-[#0D1014] text-sm text-slate-400">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-12">
          {/* Brand Column */}
          <div className="md:col-span-5">
            <Link href={lp("/")} className="inline-block">
              <img src={`${base}/zinq-logo-dark.svg`} alt="Zinq Mail" className="h-7 w-auto" />
            </Link>
            <p className="mt-4 max-w-sm text-xs leading-relaxed text-slate-400">
              {t("taglineStart")}{" "}
              <span className="font-medium text-slate-200">zinqmail.com</span>{" "}
              {t("taglineMiddle")}
              {FREE_MAIL_ENABLED && (
                <>
                  {t("taglineFree")}{" "}
                  <span className="font-medium text-slate-200">zinqmail.app</span>
                </>
              )}
              {t("taglineEnd")}
            </p>
          </div>

          {/* Link Columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <div className="text-[13px] font-medium text-white">
                {t("product")}
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link href={lp("/")} className="hover:text-white transition">
                    {t("overview")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/pricing")} className="hover:text-white transition">
                    {t("pricingCalc")}
                  </Link>
                </li>
                {FREE_MAIL_ENABLED && (
                  <li>
                    <Link href={lp("/free")} prefetch={false} className="hover:text-white transition">
                      {t("freeLabel")}
                    </Link>
                  </li>
                )}
                <li>
                  <Link href={`${base}/dns-helper`} className="hover:text-white transition">
                    {t("dnsChecker")}
                  </Link>
                </li>
                <li>
                  <Link href={`${base}/login`} prefetch={false} className="hover:text-white transition">
                    {t("webmailSignIn")}
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="text-[13px] font-medium text-white">
                {t("compare")}
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link href={lp("/compare")} className="hover:text-white transition">
                    {t("allComparisons")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/security")} className="hover:text-white transition">
                    {t("security")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/data-privacy")} className="hover:text-white transition">
                    {t("yourData")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/affiliates")} className="hover:text-white transition">
                    {t("affiliates")}
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="text-[13px] font-medium text-white">
                {t("resources")}
              </div>
              <ul className="mt-3.5 space-y-2.5 text-xs">
                <li>
                  <Link href={lp("/docs")} className="hover:text-white transition">
                    {t("docs")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/blog")} className="hover:text-white transition">
                    {t("blog")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/docs/quickstart")} className="hover:text-white transition">
                    {t("selfHosting")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/docs/domains-dns")} className="hover:text-white transition">
                    {t("dnsGuide")}
                  </Link>
                </li>
                <li>
                  <Link href={lp("/docs/mail-clients")} className="hover:text-white transition">
                    {t("mailAppSetup")}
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

        {/* Bottom Legal, Language Switcher & Domain Strip */}
        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-7 text-xs text-slate-500 sm:flex-row sm:items-center">
          <div>
            © {new Date().getFullYear()} Zinq Mail · zinqmail.com ·{" "}
            <a href="mailto:support@zinqmail.com" className="hover:text-slate-300">
              support@zinqmail.com
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href={`${base}/terms`} className="hover:text-slate-300">
              {t("terms")}
            </Link>
            <Link href={`${base}/privacy`} className="hover:text-slate-300">
              {t("privacy")}
            </Link>
            <Link href={lp("/data-privacy")} className="hover:text-slate-300">
              {t("yourData")}
            </Link>
            <Link href={`${base}/refund`} className="hover:text-slate-300">
              {t("refunds")}
            </Link>
            <Link href={lp("/affiliates")} className="hover:text-slate-300">
              {t("affiliates")}
            </Link>
            <Link href={lp("/security")} className="hover:text-slate-300">
              {t("security")}
            </Link>
            <Link href={`${base}/sitemap.xml`} className="hover:text-slate-300">
              {t("sitemap")}
            </Link>
            <Link href={lp("/status")} className="inline-flex items-center gap-1.5 hover:text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {t("systemStatus")}
            </Link>
            <LanguageSwitcher base={base} />
          </div>
        </div>
      </div>
    </footer>
  );
}
