import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "DNS Helper",
  description: "The DNS records to add for a domain that is moving its email to Zinq Mail.",
  path: "/dns-helper",
  // Each link is private to one domain; the bare page is only an error message.
  noIndex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
