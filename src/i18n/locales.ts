// Languages the app is offered in. English (messages/en.json) is the source;
// the other files are filled in by `npm run i18n:translate`, which CI runs on
// every push to main. To add a language, add it here and run that script.
export const LOCALES = [
  { code: "en", label: "English", name: "English", dir: "ltr" },
  { code: "es", label: "Español", name: "Spanish", dir: "ltr" },
  { code: "fr", label: "Français", name: "French", dir: "ltr" },
  { code: "de", label: "Deutsch", name: "German", dir: "ltr" },
  { code: "pt", label: "Português (Brasil)", name: "Brazilian Portuguese", dir: "ltr" },
  { code: "zh", label: "简体中文", name: "Simplified Chinese", dir: "ltr" },
  { code: "ar", label: "العربية", name: "Arabic", dir: "rtl" },
  { code: "it", label: "Italiano", name: "Italian", dir: "ltr" },
  { code: "hi", label: "हिन्दी", name: "Hindi", dir: "ltr" },
  { code: "ja", label: "日本語", name: "Japanese", dir: "ltr" },
  { code: "ko", label: "한국어", name: "Korean", dir: "ltr" },
  { code: "ru", label: "Русский", name: "Russian", dir: "ltr" },
  { code: "nl", label: "Nederlands", name: "Dutch", dir: "ltr" },
  { code: "tr", label: "Türkçe", name: "Turkish", dir: "ltr" },
  { code: "pl", label: "Polski", name: "Polish", dir: "ltr" },
  { code: "vi", label: "Tiếng Việt", name: "Vietnamese", dir: "ltr" },
  { code: "id", label: "Bahasa Indonesia", name: "Indonesian", dir: "ltr" },
] as const;

export type Locale = (typeof LOCALES)[number]["code"];
export const LOCALE_CODES = LOCALES.map((l) => l.code) as [Locale, ...Locale[]];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "zinq_locale";

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALE_CODES as string[]).includes(v);
}

export function localeDir(locale: string): "ltr" | "rtl" {
  return LOCALES.find((l) => l.code === locale)?.dir ?? "ltr";
}

/** Best match for an Accept-Language header, or English. */
export function pickLocale(acceptLanguage: string | null | undefined): Locale {
  for (const part of (acceptLanguage || "").split(",")) {
    const base = part.split(";")[0].trim().toLowerCase().split("-")[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/** The language someone is signing up in: the one they picked, or their browser's. */
export function signupLocale(req: {
  cookies: { get(name: string): { value: string } | undefined };
  headers: { get(name: string): string | null };
}): Locale {
  const picked = req.cookies.get(LOCALE_COOKIE)?.value;
  return isLocale(picked) ? picked : pickLocale(req.headers.get("accept-language"));
}
