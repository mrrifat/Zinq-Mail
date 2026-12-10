import type { Metadata } from "next";
import { CancelDeletion } from "./CancelDeletion";

export const metadata: Metadata = {
  title: "Cancel account deletion",
  robots: { index: false, follow: false },
};

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <CancelDeletion token={typeof token === "string" ? token : ""} />;
}
