import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { REFUND_INTRO, REFUND_SECTIONS } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Refund Policy",
  description: "Zinq Mail's refund policy: a 14-day money-back guarantee, cancellations and how to ask for a refund.",
  path: "/refund",
});

const SUMMARY = [
  "Full refund of your first payment if you ask within 14 days.",
  "Cancel any time: you keep access until the end of the period you paid for.",
  "Refunds are paid by Creem to your original payment method."
];

export default function Page() {
  return <LegalPage title="Refund Policy" path="/refund" intro={REFUND_INTRO} sections={REFUND_SECTIONS} summary={SUMMARY} />;
}
