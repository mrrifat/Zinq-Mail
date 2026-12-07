import type { Metadata } from "next";
import { DOC_PAGES } from "@/lib/docs/content";
import { DocsShell } from "@/components/docs/DocsShell";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Documentation",
  description:
    "Zinq Mail guides: set up your organisation, connect a domain (MX, SPF, DKIM, DMARC), use IMAP/SMTP mail apps, self-host with Docker, and use the REST API.",
  path: "/docs",
});

export default function DocsHomePage() {
  return <DocsShell page={DOC_PAGES[0]} isHome />;
}
