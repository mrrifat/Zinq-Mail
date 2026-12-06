/**
 * Public marketing URL (homepage, sitemap, canonicals). The app itself may
 * live on mail.<domain>; the marketing site lives on the bare domain.
 * Override with NEXT_PUBLIC_SITE_URL.
 */
function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  const app = process.env.NEXT_PUBLIC_APP_URL;
  if (!app) {
    return process.env.NODE_ENV === "production"
      ? "https://zinqmail.com"
      : "http://localhost:3000";
  }
  try {
    const url = new URL(app);
    url.hostname = url.hostname.replace(/^(mail|app|webmail)\./, "");
    return url.origin;
  } catch {
    return app.replace(/\/+$/, "");
  }
}

export const SITE_URL = resolveSiteUrl();
