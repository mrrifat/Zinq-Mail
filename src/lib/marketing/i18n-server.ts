import { headers } from "next/headers";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/locales";

/** Reads the locale determined by proxy.ts (`x-zinq-locale`) for server components. */
export async function getMarketingLocale(): Promise<Locale> {
  try {
    const h = (await headers()).get("x-zinq-locale");
    if (isLocale(h)) return h;
  } catch {
    // Fallback when called outside request scope.
  }
  return DEFAULT_LOCALE;
}
