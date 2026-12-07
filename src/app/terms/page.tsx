import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { TERMS_INTRO, TERMS_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Terms of Service",
  description: "The terms that apply when you use Zinq Mail, the hosted business email service at zinqmail.com.",
  path: "/terms",
});

export default function Page() {
  return <LegalPage title="Terms of Service" intro={TERMS_INTRO} sections={TERMS_SECTIONS} />;
}
