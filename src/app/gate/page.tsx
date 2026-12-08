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
    <main className="min-h-screen flex items-center justify-center bg-[#F7F8F4] px-4 text-[#11151B]">
      <form
        method="post"
        action="/api/gate"
        className="w-full max-w-sm space-y-4 rounded-2xl border border-[#E3E6DE] bg-white p-6"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt="zinq mail" width={296} height={72} className="h-7 w-auto" />
        <div>
          <h1 className="text-lg font-semibold">We&apos;re doing some maintenance</h1>
          <p className="mt-1 text-sm text-[#5A6370]">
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
          className="w-full rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] px-3.5 py-2.5 text-sm"
        />
        {error && <p className="text-xs text-red-700">{error}</p>}
        <button
          type="submit"
          className="h-11 w-full rounded-xl bg-[#E8693A] text-sm font-semibold text-[#11151B] hover:brightness-95"
        >
          Enter
        </button>
      </form>
    </main>
  );
}
