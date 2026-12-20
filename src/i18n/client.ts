import { isLocale, LOCALE_COOKIE } from "./locales";

/**
 * Keeps the language cookie (read by the server when it renders a page) in
 * step with the account's language setting. Reloads once when they differ,
 * for example after changing the language or signing in on a new device.
 */
export function syncLocaleCookie(language: string | undefined) {
  if (typeof document === "undefined" || !isLocale(language)) return;
  const current = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`))?.[1];
  if (current === language) return;
  document.cookie = `${LOCALE_COOKIE}=${language}; path=/; max-age=31536000; samesite=lax`;
  if (current || language !== document.documentElement.lang) window.location.reload();
}
