import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { pageMetadata } from "@/lib/marketing/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return pageMetadata({
    title: t("signupTitle"),
    description: t("signupDescription"),
    path: "/signup",
  });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
