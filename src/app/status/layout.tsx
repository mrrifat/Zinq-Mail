import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "System Status",
  description: "Live status of Zinq Mail: database, mail storage, background jobs and outbound delivery.",
  path: "/status",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
