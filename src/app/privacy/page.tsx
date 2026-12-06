import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/LegalPage";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Zinq Mail Privacy Policy.",
  alternates: { canonical: "/privacy" },
};

export default function Page() {
  return <LegalPage title="Privacy Policy" intro={PRIVACY_INTRO} sections={PRIVACY_SECTIONS} />;
}
