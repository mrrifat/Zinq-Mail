import type { Metadata } from "next";
import { SITE_URL } from "./site";

const OG_IMAGE = { url: "/og-image.png?v=2", width: 1200, height: 630, alt: "Zinq Mail" };

/**
 * Metadata for a public page: title, description, canonical URL and matching
 * Open Graph / Twitter cards. Next.js replaces (not merges) the parent's
 * openGraph object, so without this every page shares the homepage's card.
 *
 * `title` is the bare page title; the root layout's template adds "| Zinq Mail".
 */
export function pageMetadata({
  title,
  description,
  path,
  noIndex = false,
  article,
}: {
  title: string;
  description: string;
  path: string;
  noIndex?: boolean;
  /** Blog posts: an "article" card. Its image comes from the route's opengraph-image file. */
  article?: { publishedTime: string; modifiedTime?: string; authors: string[]; tags?: string[] };
}): Metadata {
  // Titles that already name the brand ("Zinq Mail vs ...") skip the suffix.
  const named = title.includes("Zinq Mail");
  const socialTitle = named ? title : `${title} | Zinq Mail`;
  return {
    title: named ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: article
      ? {
          type: "article",
          url: path,
          siteName: "Zinq Mail",
          title: socialTitle,
          description,
          ...article,
        }
      : {
          type: "website",
          url: path,
          siteName: "Zinq Mail",
          title: socialTitle,
          description,
          images: [OG_IMAGE],
        },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      ...(article ? {} : { images: [OG_IMAGE.url] }),
    },
    ...(noIndex ? { robots: { index: false, follow: true } } : {}),
  };
}

/**
 * Metadata for a signed-in or one-off page (settings, calendar, invite links):
 * its own tab title and a noindex so it never shows up in search results.
 */
export function privatePageMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: false } };
}

/**
 * BreadcrumbList structured data for a public page. The first item is always
 * the homepage; pass the rest as [name, path] in order.
 */
export function breadcrumbJsonLd(trail: [name: string, path: string][]): string {
  const items = [["Zinq Mail", "/"] as [string, string], ...trail];
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: `${SITE_URL}${path === "/" ? "" : path}`,
    })),
  }).replace(/</g, "\\u003c");
}
