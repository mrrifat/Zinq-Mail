import type { BlogPost, BlogTag } from "./types";
import { launchPost } from "./posts/launch";
import { ownDomainEmailPost } from "./posts/own-domain-email";
import { workspaceCostPost } from "./posts/google-workspace-cost";
import { spfDkimDmarcPost } from "./posts/spf-dkim-dmarc";
import { freeAddressesPost } from "./posts/free-addresses";

export type { BlogPost, BlogTag, BlogBlock, BlogFaq } from "./types";

export const BLOG_TAGS: { id: BlogTag; label: string; description: string }[] = [
  { id: "news", label: "News", description: "Launches and announcements from Zinq Mail." },
  { id: "guides", label: "Guides", description: "Plain-English guides to business email, domains and deliverability." },
  { id: "updates", label: "Updates", description: "New features and changes in Zinq Mail." },
];

const ALL_POSTS: BlogPost[] = [
  launchPost,
  ownDomainEmailPost,
  workspaceCostPost,
  spfDkimDmarcPost,
  freeAddressesPost,
];

const showDrafts = process.env.NODE_ENV !== "production";

function isLive(p: BlogPost, today: string): boolean {
  return !p.draft && p.date <= today;
}

/**
 * Published posts, newest first. Drafts and posts dated in the future stay
 * hidden on the live site (pages revalidate hourly, so a post appears on its
 * date without a redeploy). `npm run dev` shows everything.
 */
export function getPosts(tag?: BlogTag): BlogPost[] {
  const today = new Date().toISOString().slice(0, 10);
  return ALL_POSTS.filter((p) => showDrafts || isLive(p, today))
    .filter((p) => !tag || p.tag === tag)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function getPost(slug: string): BlogPost | undefined {
  return getPosts().find((p) => p.slug === slug);
}

export function getTag(id: string) {
  return BLOG_TAGS.find((t) => t.id === id);
}

export function formatPostDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Strip the inline link/bold markup for plain-text uses (RSS, meta). */
export function plainText(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1");
}

/** Plain text of a post (for word count). */
export function postText(p: BlogPost): string {
  const parts: string[] = [p.title];
  for (const b of p.body) {
    if (b.type === "ul" || b.type === "ol") parts.push(...b.items);
    else if (b.type === "table") parts.push(...b.headers, ...b.rows.flat());
    else parts.push(b.text);
  }
  for (const f of p.faq ?? []) parts.push(f.q, f.a);
  return plainText(parts.join(" "));
}

/** Other live posts, same topic first. */
export function relatedPosts(p: BlogPost, n = 2): BlogPost[] {
  const others = getPosts().filter((o) => o.slug !== p.slug);
  return [...others.filter((o) => o.tag === p.tag), ...others.filter((o) => o.tag !== p.tag)].slice(0, n);
}
