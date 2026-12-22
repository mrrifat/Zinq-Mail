import type { Metadata } from "next";
import { DEFAULT_LOCALE, isLocale, LOCALE_CODES, type Locale } from "@/i18n/locales";
import { SITE_URL } from "./site";

export const NON_DEFAULT_LOCALES = LOCALE_CODES.filter(
  (c): c is Exclude<Locale, "en"> => c !== DEFAULT_LOCALE
);

export const LOCALE_PREFIX_RE = new RegExp(`^/(${NON_DEFAULT_LOCALES.join("|")})(?=/|$)`);
export const EN_PREFIX_RE = /^\/en(?=\/|$)/;

/** Open Graph locale tag for each supported language. */
export const OG_LOCALES: Record<Locale, string> = {
  en: "en_US",
  es: "es_ES",
  fr: "fr_FR",
  de: "de_DE",
  pt: "pt_BR",
  zh: "zh_CN",
  ar: "ar_AR",
};

/** Marketing routes that support URL locale prefixes (/es, /fr, /de, /pt, /zh, /ar). */
const MARKETING_EXACT = new Set([
  "/",
  "/pricing",
  "/free",
  "/security",
  "/data-privacy",
  "/affiliates",
  "/compare",
  "/docs",
  "/blog",
  "/status",
  "/signup",
  "/terms",
  "/privacy",
  "/refund",
  "/affiliate-terms",
]);

const MARKETING_SUBPATHS = ["/compare/", "/docs/", "/blog/"];

export const LEGAL_PATHS = new Set(["/terms", "/privacy", "/refund", "/affiliate-terms"]);

export function isMarketingPath(pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (MARKETING_EXACT.has(clean)) return true;
  return MARKETING_SUBPATHS.some((p) => clean.startsWith(p));
}

export function isLegalPath(pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return LEGAL_PATHS.has(clean);
}

/** Splits `/es/pricing` into `{ locale: "es", pathname: "/pricing" }`. */
export function stripLocalePrefix(pathname: string): { locale: Locale; pathname: string; hasPrefix: boolean } {
  const m = pathname.match(LOCALE_PREFIX_RE);
  if (m && isLocale(m[1])) {
    const rest = pathname.slice(m[0].length) || "/";
    return { locale: m[1], pathname: rest, hasPrefix: true };
  }
  return { locale: DEFAULT_LOCALE, pathname: pathname || "/", hasPrefix: false };
}

/** Prefixes a marketing path with the locale (`en` stays unprefixed). */
export function localePath(path: string, locale: Locale): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return normalized;
  if (isLegalPath(normalized)) return normalized;
  return normalized === "/" ? `/${locale}` : `/${locale}${normalized}`;
}

/** Returns absolute URL map for hreflang alternates (`x-default` points to English). */
export function hreflangMap(path: string): Record<string, string> {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const languages: Record<string, string> = {};
  for (const code of LOCALE_CODES) {
    const lp = localePath(normalized, code);
    languages[code] = `${SITE_URL}${lp === "/" ? "" : lp}`;
  }
  languages["x-default"] = `${SITE_URL}${normalized === "/" ? "" : normalized}`;
  return languages;
}

export function alternatesFor(path: string, locale: Locale): Metadata["alternates"] {
  const canonical = localePath(path, locale);
  if (isLegalPath(path)) {
    return { canonical: path };
  }
  return {
    canonical,
    languages: hreflangMap(path),
  };
}
