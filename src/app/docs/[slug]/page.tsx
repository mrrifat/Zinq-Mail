import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DOC_PAGES, getDocBySlug } from "@/lib/docs/content";
import { DocsShell } from "@/components/docs/DocsShell";

export function generateStaticParams() {
  return DOC_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = getDocBySlug(slug);
  if (!page) return { title: "Docs — Zinq Mail" };
  return {
    title: `${page.title} — Zinq Mail Docs`,
    description: page.description,
  };
}

export default async function DocSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getDocBySlug(slug);
  if (!page) notFound();
  return <DocsShell page={page} isHome={slug === "quickstart"} />;
}
