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
    <main className="min-h-screen flex items-center justify-center bg-[var(--env-canvas-bg)] px-4 text-[var(--env-text)]">
      <form
        method="post"
        action="/api/gate"
        className="w-full max-w-sm space-y-4 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-6"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt="Zinq Mail" width={296} height={72} className="h-6 w-auto" />
        <div>
          <h1 className="text-lg font-semibold">We&apos;re doing some maintenance</h1>
          <p className="mt-1 text-sm text-[var(--env-muted)]">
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
          className="w-full h-9 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] zinq-input-focus"
        />
        {error && <p className="text-xs text-[var(--env-danger)]">{error}</p>}
        <button
          type="submit"
          className="h-9 w-full rounded-md text-sm font-medium transition cursor-pointer sl-btn-primary"
        >
          Enter
        </button>
      </form>
    </main>
  );
}
