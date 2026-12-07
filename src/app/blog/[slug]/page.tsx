import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import React from "react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { InlineText, PostBody } from "@/components/blog/PostBody";
import { PostList } from "@/components/blog/PostList";
import { formatPostDate, getPost, getPosts, getTag, plainText, postText, relatedPosts } from "@/lib/blog";
import { pageMetadata } from "@/lib/marketing/seo";
import { SITE_URL } from "@/lib/marketing/site";

export const revalidate = 3600;

export function generateStaticParams() {
  return getPosts().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) return { title: "Blog" };
  const meta = pageMetadata({
    title: post.seoTitle ?? post.title,
    description: post.description,
    path: `/blog/${post.slug}`,
    article: {
      publishedTime: post.date,
      modifiedTime: post.updated,
      authors: [post.author],
      tags: [getTag(post.tag)?.label ?? post.tag, ...post.keywords],
    },
  });
  return { ...meta, keywords: post.keywords, category: getTag(post.tag)?.label };
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const tag = getTag(post.tag);
  const more = relatedPosts(post);
  const url = `${SITE_URL}/blog/${post.slug}`;
  const toc = post.body.flatMap((b) => (b.type === "h2" && b.id ? [{ id: b.id, text: b.text }] : []));
  const jsonLd: Record<string, unknown>[] = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      alternativeHeadline: post.seoTitle,
      description: post.description,
      keywords: post.keywords.join(", "),
      articleSection: tag?.label,
      inLanguage: "en",
      wordCount: postText(post).split(/\s+/).filter(Boolean).length,
      datePublished: post.date,
      dateModified: post.updated ?? post.date,
      author: { "@type": "Organization", name: post.author, url: SITE_URL },
      publisher: { "@type": "Organization", name: "Zinq Mail", url: SITE_URL, logo: { "@type": "ImageObject", url: `${SITE_URL}/zinq-logo.svg` } },
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
      url,
      image: `${url}/opengraph-image`,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_URL}/blog` },
        { "@type": "ListItem", position: 3, name: tag?.label, item: `${SITE_URL}/blog/tag/${post.tag}` },
        { "@type": "ListItem", position: 4, name: post.title, item: url },
      ],
    },
  ];
  if (post.faq?.length) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: post.faq.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: plainText(f.a) },
      })),
    });
  }

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        {jsonLd.map((d, i) => (
          <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(d).replace(/</g, "\\u003c") }} />
        ))}
        <nav aria-label="Breadcrumb" className="text-xs text-[#5A6370]">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li><Link href="/" className="hover:text-copper-700">Home</Link></li>
            <li aria-hidden="true">/</li>
            <li><Link href="/blog" className="hover:text-copper-700">Blog</Link></li>
            <li aria-hidden="true">/</li>
            <li><Link href={`/blog/tag/${post.tag}`} className="hover:text-copper-700">{tag?.label}</Link></li>
          </ol>
        </nav>
        <article className="mt-6">
          <Link href={`/blog/tag/${post.tag}`} className="text-xs font-semibold uppercase tracking-wide text-copper-700">
            {tag?.label}
          </Link>
          <h1 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{post.title}</h1>
          <p className="mt-4 text-sm text-[#5A6370]">
            {post.author} · <time dateTime={post.date}>{formatPostDate(post.date)}</time> · {post.readMinutes} min read
          </p>
          {toc.length > 2 && (
            <nav aria-label="On this page" className="mt-8 rounded-2xl border border-[#E3E6DE] bg-white p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5A6370]">On this page</p>
              <ol className="mt-3 space-y-1.5 text-sm">
                {toc.map((t) => (
                  <li key={t.id}><a href={`#${t.id}`} className="text-[#11151B] hover:text-copper-700">{t.text}</a></li>
                ))}
                {post.faq?.length ? <li><a href="#faq" className="text-[#11151B] hover:text-copper-700">Questions and answers</a></li> : null}
              </ol>
            </nav>
          )}
          <div className="mt-10"><PostBody blocks={post.body} /></div>
          {post.faq?.length ? (
            <section className="mt-14">
              <h2 id="faq" className="scroll-mt-24 font-display text-2xl font-semibold tracking-tight">Questions and answers</h2>
              <dl className="mt-6 divide-y divide-[#E3E6DE] rounded-2xl border border-[#E3E6DE] bg-white">
                {post.faq.map((f) => (
                  <div key={f.q} className="p-5">
                    <dt className="font-semibold text-[#11151B]">{f.q}</dt>
                    <dd className="mt-2 text-[15px] leading-relaxed text-[#3A424D]"><InlineText text={f.a} /></dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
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
