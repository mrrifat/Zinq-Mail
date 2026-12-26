import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { pageMetadata } from "@/lib/marketing/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return pageMetadata({
    title: t("dnsHelperTitle"),
    description: t("dnsHelperDescription"),
    path: "/dns-helper",
    // Each link is private to one domain; the bare page is only an error message.
    noIndex: true,
  });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
