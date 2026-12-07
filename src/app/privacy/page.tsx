import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Privacy Policy",
  description: "How Zinq Mail collects, uses, stores and protects your data, where it is stored, and your rights over it.",
  path: "/privacy",
});

export default function Page() {
  return <LegalPage title="Privacy Policy" intro={PRIVACY_INTRO} sections={PRIVACY_SECTIONS} />;
}
