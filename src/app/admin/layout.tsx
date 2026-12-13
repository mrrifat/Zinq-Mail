import type { Metadata } from "next";
import { privatePageMetadata } from "@/lib/marketing/seo";
import { requireOrgAdminPage } from "@/lib/page-guards";

export const metadata: Metadata = privatePageMetadata("Admin console");

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireOrgAdminPage();
  return children;
}
