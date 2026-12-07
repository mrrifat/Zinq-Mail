import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { SITE_URL } from "@/lib/marketing/site";
import { isNoIndex } from "@/lib/site/gate";

export default async function robots(): Promise<MetadataRoute.Robots> {
  // The webmail host (mail.<domain>) serves the same pages as the marketing
  // site. Keep it out of search results so Google only indexes zinqmail.com.
  const host = ((await headers()).get("host") || "").split(":")[0].toLowerCase();
  // Maintenance: keep every crawler out.
  if (isNoIndex() || /^(mail|app|webmail)\./.test(host)) {
    return { rules: { userAgent: "*", disallow: "/" } };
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
