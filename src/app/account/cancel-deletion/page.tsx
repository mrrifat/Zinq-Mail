import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CancelDeletion } from "./CancelDeletion";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: t("cancelDeletionTitle"),
    robots: { index: false, follow: false },
  };
}

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <CancelDeletion token={typeof token === "string" ? token : ""} />;
}
