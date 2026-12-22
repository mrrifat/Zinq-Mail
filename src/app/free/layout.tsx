import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { localePath } from "@/lib/marketing/i18n";
import { getMarketingLocale } from "@/lib/marketing/i18n-server";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.free" });
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription"),
    path: "/free",
    locale,
    noIndex: !FREE_MAIL_ENABLED,
  });
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.free" });
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: breadcrumbJsonLd([[t("metaTitle"), localePath("/free", locale)]]),
        }}
      />
      {children}
    </>
  );
}
