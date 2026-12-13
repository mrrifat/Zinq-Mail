import type { Metadata } from "next";
import { privatePageMetadata } from "@/lib/marketing/seo";

// A personal link, shared by its owner: keep it out of search results.
export const metadata: Metadata = privatePageMetadata("Book a time");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
