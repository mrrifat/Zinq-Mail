import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DOC_PAGES, getDocBySlug } from "@/lib/docs/content";
import { DocsShell } from "@/components/docs/DocsShell";
import { SITE_URL } from "@/lib/marketing/site";
import { pageMetadata } from "@/lib/marketing/seo";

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
  if (!page) return { title: "Docs" };
  return pageMetadata({
    title: `${page.title} (Docs)`,
    description: page.description,
    path: `/docs/${page.slug}`,
  });
}

export default async function DocSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getDocBySlug(slug);
  if (!page) notFound();
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: page.title,
      description: page.description,
      url: `${SITE_URL}/docs/${page.slug}`,
      inLanguage: "en",
      publisher: { "@type": "Organization", name: "Zinq Mail", url: SITE_URL },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Docs", item: `${SITE_URL}/docs` },
        { "@type": "ListItem", position: 2, name: page.title, item: `${SITE_URL}/docs/${page.slug}` },
      ],
    },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <DocsShell page={page} isHome={slug === "quickstart"} />
    </>
  );
}
