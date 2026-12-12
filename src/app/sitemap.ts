import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { isFreeDomain } from "@/lib/free/constants";
import { getPosts } from "@/lib/blog";
import { DOC_PAGES } from "@/lib/docs/content";
import { COMPARISONS } from "@/lib/marketing/comparisons";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { SITE_URL } from "@/lib/marketing/site";

// Blog posts dated in the future join the sitemap on their day.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // On zinqmail.app / zinq.im the sitemap lists only that domain's home page.
  const host = ((await headers()).get("host") || "").split(":")[0].toLowerCase().replace(/^www\./, "");
  if (isFreeDomain(host)) {
    return FREE_MAIL_ENABLED
      ? [{ url: `https://${host}/`, lastModified: new Date(), changeFrequency: "monthly", priority: 1 }]
      : [];
  }

  const baseUrl = SITE_URL;

  const docEntries: MetadataRoute.Sitemap = DOC_PAGES.map((p) => ({
    url: `${baseUrl}/docs/${p.slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  const compareEntries: MetadataRoute.Sitemap = COMPARISONS.map((c) => ({
    url: `${baseUrl}/compare/${c.slug}`,
    lastModified: new Date(),
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  const blogEntries: MetadataRoute.Sitemap = getPosts().map((p) => ({
    url: `${baseUrl}/blog/${p.slug}`,
    lastModified: new Date(`${p.updated ?? p.date}T12:00:00Z`),
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  return [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/pricing`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/compare`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${baseUrl}/docs`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/signup`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/status`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.4,
    },
    {
      url: `${baseUrl}/affiliates`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
    ...["security", "legal", "terms", "privacy", "cookies", "acceptable-use", "dpa", "refund", "delete-account", "affiliate-terms"].map((slug) => ({
      url: `${baseUrl}/${slug}`,
      lastModified: new Date(),
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
    ...(FREE_MAIL_ENABLED
      ? [
          {
            url: `${baseUrl}/free`,
            lastModified: new Date(),
            changeFrequency: "monthly" as const,
            priority: 0.85,
          },
        ]
      : []),
    {
      url: `${baseUrl}/blog`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    },
    ...blogEntries,
    ...compareEntries,
    ...docEntries,
  ];
}
