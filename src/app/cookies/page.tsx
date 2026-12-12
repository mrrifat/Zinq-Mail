import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { COOKIES_INTRO, COOKIES_SECTIONS } from "@/lib/legal/policies";

export const metadata: Metadata = pageMetadata({
  title: "Cookie Policy",
  description: "Every cookie Zinq Mail sets and why. No advertising, analytics or tracking cookies.",
  path: "/cookies",
});

const SUMMARY = [
  "Only cookies needed to run the service, plus a referral cookie if you followed a partner's link.",
  "No advertising, analytics or tracking cookies.",
  "You can remove the referral cookie with one click."
];

export default function Page() {
  return <LegalPage title="Cookie Policy" path="/cookies" intro={COOKIES_INTRO} sections={COOKIES_SECTIONS} summary={SUMMARY} />;
}
