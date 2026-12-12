import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { TERMS_INTRO, TERMS_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Terms of Service",
  description: "The terms for using Zinq Mail: accounts, acceptable use, payment, cancellation and liability.",
  path: "/terms",
});

const SUMMARY = [
  "Your email belongs to you.",
  "No spam or abuse: see the [Acceptable Use Policy](/acceptable-use).",
  "Monthly and yearly plans renew until you cancel, and you can cancel any time.",
  "You can delete your account or organisation yourself."
];

export default function Page() {
  return <LegalPage title="Terms of Service" path="/terms" intro={TERMS_INTRO} sections={TERMS_SECTIONS} summary={SUMMARY} />;
}
