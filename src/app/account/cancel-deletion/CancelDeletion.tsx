"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";

export function CancelDeletion({ token }: { token: string }) {
  const t = useTranslations("auth");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState(() => (token ? "" : t("linkMissingCode")));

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
        setError(data.error || t("couldNotCancelTheDeletion2"));
        setState("idle");
        return;
      }
      setState("done");
    } catch {
      setError(t("networkErrorTryAgain"));
      setState("idle");
    }
  }

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827] py-16 px-4">
      <div className="max-w-md mx-auto space-y-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt={t("zinqMail")} className="h-6 w-auto" />
        <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 sm:p-8 space-y-4">
          {state === "done" ? (
            <>
              <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">{t("yourAccountIsBack")}</h1>
              <p className="text-[14px] leading-6 text-[#4B5563]">{t("nothingWasDeletedSignIn")}</p>
              <Link
                href="/login"
                className="inline-flex h-9 items-center px-4 rounded-md bg-[#C94A1E] hover:bg-[#B13D16] text-white text-sm font-medium"
              >{t("signIn")}</Link>
            </>
          ) : (
            <>
              <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">{t("cancelAccountDeletion")}</h1>
              <p className="text-[14px] leading-6 text-[#4B5563]">{t("yourZinqMailAccountIs")}</p>
              {error && (
                <div className="px-3.5 py-2.5 rounded-lg bg-red-50 text-[13px] text-red-700">{error}</div>
              )}
              <button
                type="button"
                onClick={cancel}
                disabled={!token || state === "busy"}
                className="h-9 px-4 rounded-md bg-[#C94A1E] hover:bg-[#B13D16] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {state === "busy" ? t("cancelling") : t("keepMyAccount")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
