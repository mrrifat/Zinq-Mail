import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { DPA_INTRO, DPA_SECTIONS } from "@/lib/legal/policies";

export const metadata: Metadata = pageMetadata({
  title: "Data Processing Agreement",
  description: "Zinq Mail's GDPR data processing agreement (Article 28) for business customers, with our list of subprocessors.",
  path: "/dpa",
});

const SUMMARY = [
  "Your organisation controls its mail; we process it only to run the service.",
  "Applies automatically to every Zinq Cloud organisation. No signature needed.",
  "Lists our subprocessors and security measures, and our breach notice promise."
];

export default function Page() {
  return <LegalPage title="Data Processing Agreement" path="/dpa" intro={DPA_INTRO} sections={DPA_SECTIONS} summary={SUMMARY} />;
}
