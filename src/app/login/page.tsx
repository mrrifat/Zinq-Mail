import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import HomePage from "../page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: { absolute: t("loginTitle") },
    description: t("loginDescription"),
    alternates: { canonical: "/login" },
    robots: { index: false, follow: true },
  };
}

export default function LoginPage() {
  return <HomePage />;
}
