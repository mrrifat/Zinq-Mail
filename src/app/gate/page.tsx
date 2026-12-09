import type { Metadata } from "next";
import { safeNext } from "@/lib/site/gate";

export const metadata: Metadata = {
  title: "Zinq Mail is being updated",
  robots: { index: false, follow: false },
};

export default async function GatePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; e?: string }>;
}) {
  const { next, e } = await searchParams;
  const error =
    e === "wrong" ? "That password isn't right." : e === "wait" ? "Too many tries. Please wait 10 minutes." : "";

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F8F9FB] px-4 text-[#111827]">
      <form
        method="post"
        action="/api/gate"
        className="w-full max-w-sm space-y-4 rounded-xl border border-[#E5E7EB] bg-white p-6"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt="Zinq Mail" width={296} height={72} className="h-6 w-auto" />
        <div>
          <h1 className="text-lg font-semibold">We&apos;re doing some maintenance</h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            The site is closed for now. Mail apps keep working as normal.
          </p>
        </div>
        <input type="hidden" name="next" value={safeNext(next)} />
        <input
          type="password"
          name="password"
          required
          autoFocus
          placeholder="Password"
          aria-label="Password"
          className="w-full h-9 rounded-md border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827] placeholder:text-[#6B7280] zinq-input-focus"
        />
        {error && <p className="text-xs text-[#C0262D]">{error}</p>}
        <button
          type="submit"
          className="h-9 w-full rounded-md bg-[#C94A1E] text-sm font-medium text-white hover:bg-[#B13D16] transition cursor-pointer"
        >
          Enter
        </button>
      </form>
    </main>
  );
}
