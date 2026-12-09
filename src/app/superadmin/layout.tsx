import type { Metadata } from "next";
import { requirePlatformPage } from "@/lib/page-guards";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePlatformPage();
  return children;
}
