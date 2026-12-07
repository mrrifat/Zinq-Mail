import type { Metadata } from "next";
import { notFound } from "next/navigation";
import React from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { PostList, TagNav } from "@/components/blog/PostList";
import { BLOG_TAGS, getPosts, getTag } from "@/lib/blog";
import { pageMetadata } from "@/lib/marketing/seo";

export const revalidate = 3600;

export function generateStaticParams() {
  return BLOG_TAGS.map((t) => ({ tag: t.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ tag: string }> }): Promise<Metadata> {
  const tag = getTag((await params).tag);
  if (!tag) return { title: "Blog" };
  return pageMetadata({ title: `${tag.label}: Zinq Mail blog`, description: tag.description, path: `/blog/tag/${tag.id}` });
}

export default async function BlogTagPage({ params }: { params: Promise<{ tag: string }> }) {
  const tag = getTag((await params).tag);
  if (!tag) notFound();
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <h1 className="font-display text-4xl font-bold tracking-tight">{tag.label}</h1>
        <p className="mt-3 max-w-2xl text-base text-[#5A6370]">{tag.description}</p>
        <div className="mt-8"><TagNav active={tag.id} /></div>
        <PostList posts={getPosts(tag.id)} />
      </main>
      <MarketingFooter />
    </div>
  );
}
