import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Privacy Policy",
  description: "How Zinq Mail collects, uses, stores and protects your data, where it is stored, and your rights over it.",
  path: "/privacy",
});

const SUMMARY = [
  "We don't show ads, sell your data, read your mail or use it to train AI.",
  "Servers are in the EU (Denmark). Mail files are stored in the EU or US, as chosen for your account.",
  "Optional features like AI help are off until you turn them on.",
  "You can export your mail and delete your account yourself, at any time."
];

export default function Page() {
  return <LegalPage title="Privacy Policy" path="/privacy" intro={PRIVACY_INTRO} sections={PRIVACY_SECTIONS} summary={SUMMARY} />;
}
