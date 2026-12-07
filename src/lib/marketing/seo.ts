import type { Metadata } from "next";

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
