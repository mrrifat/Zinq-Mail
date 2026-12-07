import Link from "next/link";
import React from "react";
import { BLOG_TAGS, formatPostDate, getTag, type BlogPost, type BlogTag } from "@/lib/blog";

export function TagNav({ active }: { active?: BlogTag }) {
  const cls = (on: boolean) =>
    `rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
      on ? "border-[#11151B] bg-[#11151B] text-white" : "border-[#E3E6DE] bg-white text-[#5A6370] hover:border-copper-300 hover:text-[#11151B]"
    }`;
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Blog topics">
      <Link href="/blog" className={cls(!active)}>All</Link>
      {BLOG_TAGS.map((t) => (
        <Link key={t.id} href={`/blog/tag/${t.id}`} className={cls(active === t.id)}>{t.label}</Link>
      ))}
    </nav>
  );
}

export function PostList({ posts }: { posts: BlogPost[] }) {
  if (posts.length === 0) {
    return <p className="mt-10 text-[#5A6370]">No posts here yet. Check back soon.</p>;
  }
  return (
    <ul className="mt-10 grid gap-5 sm:grid-cols-2">
      {posts.map((p) => (
        <li key={p.slug}>
          <Link
            href={`/blog/${p.slug}`}
            className="group flex h-full flex-col rounded-2xl border border-[#E3E6DE] bg-white p-6 transition hover:border-copper-300 hover:shadow-sm"
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-copper-700">
              {getTag(p.tag)?.label}
            </span>
            <span className="mt-2 font-display text-xl font-semibold leading-snug text-[#11151B] group-hover:text-copper-700">
              {p.title}
            </span>
            <span className="mt-2 flex-1 text-sm leading-relaxed text-[#5A6370]">{p.description}</span>
            <span className="mt-4 text-xs text-[#5A6370]">
              {formatPostDate(p.date)} · {p.readMinutes} min read
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
