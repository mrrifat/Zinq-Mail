import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { AFFILIATE_TERMS_INTRO, AFFILIATE_TERMS_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Affiliate Program Terms",
  description: "The terms for partners who refer customers to Zinq Mail and earn a commission through Creem.",
  path: "/affiliate-terms",
});

export default function Page() {
  return <LegalPage title="Affiliate Program Terms" path="/affiliate-terms" intro={AFFILIATE_TERMS_INTRO} sections={AFFILIATE_TERMS_SECTIONS} />;
}
