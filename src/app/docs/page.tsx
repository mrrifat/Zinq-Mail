import type { Metadata } from "next";
import { DOC_PAGES } from "@/lib/docs/content";
import { DocsShell } from "@/components/docs/DocsShell";

export const metadata: Metadata = {
  title: "Documentation — Zinq Mail",
  description:
    "Self-hosting, DNS & deliverability, IMAP/SMTP clients, and security documentation for Zinq Mail.",
};

export default function DocsHomePage() {
  return <DocsShell page={DOC_PAGES[0]} isHome />;
}
