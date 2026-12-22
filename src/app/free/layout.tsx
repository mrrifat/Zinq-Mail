import type { Metadata } from "next";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Free Private Email Address",
  description:
    "A free, private email address with no ads, from Zinq Mail: 1 GB of storage, webmail, and any mail app over IMAP and SMTP.",
  path: "/free",
  // Free email is switched off until its domains are live.
  noIndex: !FREE_MAIL_ENABLED,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd([["Free email", "/free"]]) }} />
      {children}
    </>
  );
}
