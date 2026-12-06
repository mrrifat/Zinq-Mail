import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/LegalPage";
import { REFUND_INTRO, REFUND_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = {
  title: "Refund Policy",
  description: "Zinq Mail Refund Policy.",
  alternates: { canonical: "/refund" },
};

export default function Page() {
  return <LegalPage title="Refund Policy" intro={REFUND_INTRO} sections={REFUND_SECTIONS} />;
}
