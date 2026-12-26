import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return pageMetadata({
    title: t("freeTitle"),
    description: t("freeDescription"),
    path: "/free",
    // Free email is switched off until its domains are live.
    noIndex: !FREE_MAIL_ENABLED,
  });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd([["Free email", "/free"]]) }} />
      {children}
    </>
  );
}
