import type { Metadata } from "next";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Start Your 14-Day Free Trial",
  description:
    "Create your Zinq Mail organisation in minutes: business email on your own domain for the whole team at one flat price. No card needed for the 14-day trial.",
  path: "/signup",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
