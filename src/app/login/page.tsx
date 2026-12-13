import type { Metadata } from "next";
import HomePage from "../page";

export const metadata: Metadata = {
  title: { absolute: "Sign in to Zinq Mail" },
  description: "Sign in to your Zinq Mail webmail.",
  alternates: { canonical: "/login" },
  robots: { index: false, follow: true },
};

export default function LoginPage() {
  return <HomePage />;
}
