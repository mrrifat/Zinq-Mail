import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { AUP_INTRO, AUP_SECTIONS } from "@/lib/legal/policies";

export const metadata: Metadata = pageMetadata({
  title: "Acceptable Use Policy",
  description: "The rules for sending email with Zinq Mail: no spam, phishing, malware or abuse, and how we enforce them.",
  path: "/acceptable-use",
});

const SUMMARY = [
  "Email people who know you or asked to hear from you.",
  "No phishing, malware, scams or illegal content.",
  "Spammy accounts have sending paused automatically, with a way to ask for a review."
];

export default function Page() {
  return <LegalPage title="Acceptable Use Policy" path="/acceptable-use" intro={AUP_INTRO} sections={AUP_SECTIONS} summary={SUMMARY} />;
}
