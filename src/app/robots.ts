import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { isFreeDomain } from "@/lib/free/constants";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { SITE_URL } from "@/lib/marketing/site";
import { isNoIndex } from "@/lib/site/gate";

export default async function robots(): Promise<MetadataRoute.Robots> {
  // The webmail host (mail.<domain>) serves the same pages as the marketing
  // site. Keep it out of search results so Google only indexes zinqmail.com.
  const host = ((await headers()).get("host") || "").split(":")[0].toLowerCase();
  // Maintenance: keep every crawler out.
  if (isNoIndex()) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  // Webmail host: crawlers may fetch pages so they see the X-Robots-Tag
  // noindex header set in proxy.ts (a page blocked here can't show it).
  if (/^(mail|app|webmail)\./.test(host)) {
    return { rules: { userAgent: "*", allow: "/", disallow: "/api/" } };
  }

  // Free-address domains only have a home page; until they open, stay out.
  const bare = host.replace(/^www\./, "");
  if (isFreeDomain(bare)) {
    return FREE_MAIL_ENABLED
      ? { rules: { userAgent: "*", allow: "/" }, sitemap: `https://${bare}/sitemap.xml`, host: `https://${bare}` }
      : { rules: { userAgent: "*", disallow: "/" } };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin",
        "/superadmin",
        "/settings",
        "/calendar",
        "/login",
        "/dns-helper",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
