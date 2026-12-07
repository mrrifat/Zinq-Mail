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

export interface BlogPost {
  slug: string;
  title: string;
  /** Meta description and card summary (about 150 characters). */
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
