import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { REFUND_INTRO, REFUND_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Refund Policy",
  description: "When and how you can get a refund for a Zinq Mail subscription.",
  path: "/refund",
});

export default function Page() {
  return <LegalPage title="Refund Policy" intro={REFUND_INTRO} sections={REFUND_SECTIONS} />;
}
