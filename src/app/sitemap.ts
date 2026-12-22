import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { LOCALE_CODES } from "@/i18n/locales";
import { isFreeDomain } from "@/lib/free/constants";
import { getPosts } from "@/lib/blog";
import { DOC_PAGES } from "@/lib/docs/content";
import { COMPARISONS } from "@/lib/marketing/comparisons";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { hreflangMap, localePath } from "@/lib/marketing/i18n";
import { SITE_URL } from "@/lib/marketing/site";

// Blog posts dated in the future join the sitemap on their day.
export const revalidate = 3600;

function localizedEntries(
  path: string,
  opts: Pick<MetadataRoute.Sitemap[number], "changeFrequency" | "priority" | "lastModified">
): MetadataRoute.Sitemap {
  const languages = hreflangMap(path);
  return LOCALE_CODES.map((code) => {
    const lp = localePath(path, code);
    return {
      url: `${SITE_URL}${lp === "/" ? "" : lp}`,
      ...(opts.lastModified ? { lastModified: opts.lastModified } : {}),
      changeFrequency: opts.changeFrequency,
      priority: opts.priority,
      alternates: { languages },
    };
  });
}

// Only blog posts carry a lastModified: they are the only pages with a real
// edit date. A made-up "today" on every page teaches crawlers to ignore it.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // On zinqmail.app / zinq.im the sitemap lists only that domain's home page.
  const host = ((await headers()).get("host") || "").split(":")[0].toLowerCase().replace(/^www\./, "");
  if (isFreeDomain(host)) {
    return FREE_MAIL_ENABLED
      ? [{ url: `https://${host}/`, changeFrequency: "monthly", priority: 1 }]
      : [];
  }

  const baseUrl = SITE_URL;

  const docEntries: MetadataRoute.Sitemap = DOC_PAGES.flatMap((p) =>
    localizedEntries(`/docs/${p.slug}`, {
      changeFrequency: "weekly",
      priority: 0.8,
    })
  );

  const compareEntries: MetadataRoute.Sitemap = COMPARISONS.flatMap((c) =>
    localizedEntries(`/compare/${c.slug}`, {
      changeFrequency: "monthly",
      priority: 0.8,
    })
  );

  const blogEntries: MetadataRoute.Sitemap = getPosts().flatMap((p) =>
    localizedEntries(`/blog/${p.slug}`, {
      lastModified: new Date(`${p.updated ?? p.date}T12:00:00Z`),
      changeFrequency: "monthly",
      priority: 0.7,
    })
  );

  // Legal pages remain English only.
  const legalEntries: MetadataRoute.Sitemap = ["terms", "privacy", "refund", "affiliate-terms"].map((slug) => ({
    url: `${baseUrl}/${slug}`,
    changeFrequency: "yearly" as const,
    priority: 0.3,
  }));

  return [
    ...localizedEntries("/", { changeFrequency: "weekly", priority: 1 }),
    ...localizedEntries("/pricing", { changeFrequency: "weekly", priority: 0.9 }),
    ...localizedEntries("/signup", { changeFrequency: "monthly", priority: 0.7 }),
    ...localizedEntries("/compare", { changeFrequency: "monthly", priority: 0.85 }),
    ...localizedEntries("/docs", { changeFrequency: "weekly", priority: 0.9 }),
    ...localizedEntries("/status", { changeFrequency: "daily", priority: 0.4 }),
    ...localizedEntries("/affiliates", { changeFrequency: "monthly", priority: 0.5 }),
    ...localizedEntries("/security", { changeFrequency: "yearly", priority: 0.3 }),
    ...localizedEntries("/data-privacy", { changeFrequency: "yearly", priority: 0.3 }),
    ...legalEntries,
    ...(FREE_MAIL_ENABLED
      ? localizedEntries("/free", { changeFrequency: "monthly", priority: 0.85 })
      : []),
    ...localizedEntries("/blog", { changeFrequency: "weekly", priority: 0.8 }),
    ...blogEntries,
    ...compareEntries,
    ...docEntries,
  ];
}
