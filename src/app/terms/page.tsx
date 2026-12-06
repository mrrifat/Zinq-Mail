import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/LegalPage";
import { TERMS_INTRO, TERMS_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Zinq Mail Terms of Service.",
  alternates: { canonical: "/terms" },
};

export default function Page() {
  return <LegalPage title="Terms of Service" intro={TERMS_INTRO} sections={TERMS_SECTIONS} />;
}
