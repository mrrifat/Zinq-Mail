import type { Metadata } from "next";
import { privatePageMetadata } from "@/lib/marketing/seo";

// A secret link from a booking email: keep it out of search results.
export const metadata: Metadata = privatePageMetadata("Your booking");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
