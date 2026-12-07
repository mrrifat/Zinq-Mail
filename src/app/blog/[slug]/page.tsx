import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import React from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { PostBody } from "@/components/blog/PostBody";
import { PostList } from "@/components/blog/PostList";
import { formatPostDate, getPost, getPosts, getTag } from "@/lib/blog";
import { pageMetadata } from "@/lib/marketing/seo";
import { SITE_URL } from "@/lib/marketing/site";

export const revalidate = 3600;

export function generateStaticParams() {
  return getPosts().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) return { title: "Blog" };
  return pageMetadata({
    title: post.title,
    description: post.description,
    path: `/blog/${post.slug}`,
    article: {
      publishedTime: post.date,
      modifiedTime: post.updated,
      authors: [post.author],
      tags: [getTag(post.tag)?.label ?? post.tag],
    },
  });
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const tag = getTag(post.tag);
  const more = getPosts().filter((p) => p.slug !== post.slug).slice(0, 2);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    dateModified: post.updated ?? post.date,
    author: { "@type": "Organization", name: post.author, url: SITE_URL },
    publisher: { "@type": "Organization", name: "Zinq Mail", logo: { "@type": "ImageObject", url: `${SITE_URL}/zinq-logo.svg` } },
    mainEntityOfPage: `${SITE_URL}/blog/${post.slug}`,
    image: `${SITE_URL}/blog/${post.slug}/opengraph-image`,
  };

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        <Link href="/blog" className="text-xs font-medium text-copper-700">← All posts</Link>
        <article className="mt-6">
          <Link href={`/blog/tag/${post.tag}`} className="text-xs font-semibold uppercase tracking-wide text-copper-700">
            {tag?.label}
          </Link>
          <h1 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{post.title}</h1>
          <p className="mt-4 text-sm text-[#5A6370]">
            {post.author} · <time dateTime={post.date}>{formatPostDate(post.date)}</time> · {post.readMinutes} min read
          </p>
          <div className="mt-10"><PostBody blocks={post.body} /></div>
        </article>
        {more.length > 0 && (
          <section className="mt-16 border-t border-[#E3E6DE] pt-10">
            <h2 className="font-display text-xl font-semibold">Keep reading</h2>
            <PostList posts={more} />
          </section>
        )}
      </main>
      <MarketingFooter />
    </div>
  );
}
