import type { Metadata } from "next";
import React from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { PostList, TagNav } from "@/components/blog/PostList";
import { getPosts } from "@/lib/blog";
import { pageMetadata } from "@/lib/marketing/seo";
import { SITE_URL } from "@/lib/marketing/site";

// Posts dated in the future appear on their day without a redeploy.
export const revalidate = 3600;

export const metadata: Metadata = {
  ...pageMetadata({
    title: "Blog: business email guides and news",
    description:
      "News from Zinq Mail and plain-English guides to business email: custom domains, SPF/DKIM/DMARC, deliverability and cutting your email bill.",
    path: "/blog",
  }),
  alternates: { canonical: "/blog", types: { "application/rss+xml": "/blog/rss.xml" } },
};

export default function BlogIndexPage() {
  const posts = getPosts();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: "Zinq Mail blog",
    url: `${SITE_URL}/blog`,
    description: "News from Zinq Mail and plain-English guides to business email.",
    publisher: { "@type": "Organization", name: "Zinq Mail", url: SITE_URL },
    blogPost: posts.map((p) => ({
      "@type": "BlogPosting",
      headline: p.title,
      url: `${SITE_URL}/blog/${p.slug}`,
      datePublished: p.date,
      description: p.description,
    })),
  };
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        <h1 className="font-display text-4xl font-bold tracking-tight">Zinq Mail blog</h1>
        <p className="mt-3 max-w-2xl text-base text-[#5A6370]">
          News from Zinq Mail, and plain-English guides to business email.
        </p>
        <div className="mt-8"><TagNav /></div>
        <PostList posts={posts} />
        <p className="mt-12 text-sm text-[#5A6370]">
          Follow along with the <a href="/blog/rss.xml" className="font-medium text-copper-700 underline underline-offset-2">RSS feed</a>.
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}
