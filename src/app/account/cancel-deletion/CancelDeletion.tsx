"use client";

import Link from "next/link";
import { useState } from "react";

export function CancelDeletion({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState(token ? "" : "This link is missing its code. Open the link from the email again.");

  async function cancel() {
    setState("busy");
    setError("");
    try {
      const res = await fetch("/api/account/delete/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not cancel the deletion.");
        setState("idle");
        return;
      }
      setState("done");
    } catch {
      setError("Network error. Try again.");
      setState("idle");
    }
  }

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827] py-16 px-4">
      <div className="max-w-md mx-auto space-y-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt="Zinq Mail" className="h-6 w-auto" />
        <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 sm:p-8 space-y-4">
          {state === "done" ? (
            <>
              <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">Your account is back</h1>
              <p className="text-[14px] leading-6 text-[#4B5563]">
                Nothing was deleted. Sign in to use your mailbox again. If you didn&apos;t ask for the
                deletion yourself, change your password after you sign in.
              </p>
              <Link
                href="/login"
                className="inline-flex h-9 items-center px-4 rounded-md bg-[#C94A1E] hover:bg-[#B13D16] text-white text-sm font-medium"
              >
                Sign in
              </Link>
            </>
          ) : (
            <>
              <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">Cancel account deletion</h1>
              <p className="text-[14px] leading-6 text-[#4B5563]">
                Your Zinq Mail account is switched off and will be deleted at the end of the grace period.
                Cancel now to keep your mail, contacts and settings.
              </p>
              {error && (
                <div className="px-3.5 py-2.5 rounded-lg bg-red-50 text-[13px] text-red-700">{error}</div>
              )}
              <button
                type="button"
                onClick={cancel}
                disabled={!token || state === "busy"}
                className="h-9 px-4 rounded-md bg-[#C94A1E] hover:bg-[#B13D16] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {state === "busy" ? "Cancelling..." : "Keep my account"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
