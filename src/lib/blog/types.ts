/** Blog post data. Inline text supports [link text](/path) and **bold**. */
export type BlogTag = "news" | "guides" | "updates";

export type BlogBlock =
  | { type: "p"; text: string }
  | { type: "h2"; text: string; id?: string }
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "callout"; title?: string; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "quote"; text: string };

export interface BlogFaq {
  q: string;
  /** Plain answer; inline [links](/x) and **bold** allowed. */
  a: string;
}

export interface BlogPost {
  slug: string;
  /** On-page H1. */
  title: string;
  /** Search-result title, keyword first, at most about 60 characters. Falls back to `title`. */
  seoTitle?: string;
  /** Main search phrases this post targets (meta keywords, schema, and our own checks). */
  keywords: string[];
  /** Shown at the end of the post and sent to Google as FAQPage data. */
  faq?: BlogFaq[];
  /** Meta description and card summary, 120-160 characters. */
  description: string;
  tag: BlogTag;
  /** ISO date, e.g. "2026-12-07". */
  date: string;
  updated?: string;
  author: string;
  readMinutes: number;
  /** Hidden from the live site (lists, sitemap, RSS, its own URL). Visible in `npm run dev`. */
  draft?: boolean;
  body: BlogBlock[];
}
