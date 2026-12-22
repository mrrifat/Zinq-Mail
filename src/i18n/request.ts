import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import en from "../../messages/en.json";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, pickLocale, type Locale } from "./locales";

type Messages = Record<string, unknown>;

// English fills any key a language file doesn't have yet, so a new string
// shows in English until the translate step has run.
function withFallback(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = base[k];
    out[k] =
      v && typeof v === "object" && b && typeof b === "object"
        ? withFallback(b as Messages, v as Messages)
        : v;
  }
  return out;
}

export default getRequestConfig(async () => {
  const headerLocale = (await headers()).get("x-zinq-locale");
  const cookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale = isLocale(headerLocale)
    ? headerLocale
    : isLocale(cookie)
      ? cookie
      : pickLocale((await headers()).get("accept-language"));
  if (locale === DEFAULT_LOCALE) return { locale, messages: en };
  const own = (await import(`../../messages/${locale}.json`)).default as Messages;
  return { locale, messages: withFallback(en as Messages, own) };
});
