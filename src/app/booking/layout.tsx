import type { Metadata } from "next";
import { privatePageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = privatePageMetadata("Booking page");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
