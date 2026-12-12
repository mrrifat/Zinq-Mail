import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";
import { LegalPage } from "@/components/marketing/LegalPage";
import { DELETE_ACCOUNT_INTRO, DELETE_ACCOUNT_SECTIONS } from "@/lib/legal/policies";

export const metadata: Metadata = pageMetadata({
  title: "Deleting your account",
  description: "How to delete your Zinq Mail account, what gets deleted, what we keep and how to change your mind.",
  path: "/delete-account",
});

export default function Page() {
  return <LegalPage title="Deleting your account" path="/delete-account" intro={DELETE_ACCOUNT_INTRO} sections={DELETE_ACCOUNT_SECTIONS} />;
}
