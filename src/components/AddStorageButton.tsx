"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { sendRequest } from "@/lib/client-request";

export function AddStorageButton({ token, size }: { token: string; size: string }) {
  const t = useTranslations("billing");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    setBusy(true);
    setError("");
    try {
      const res = await sendRequest("/api/cloud/billing/storage/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t("couldNotAddStorage"));
      router.push("/admin?billing=open");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("somethingWentWrong"));
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => void add()}
        className="inline-flex items-center gap-2 rounded-xl bg-[var(--env-accent)] px-4 py-2 text-sm font-semibold text-[var(--env-text)] hover:brightness-95 disabled:opacity-50"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {t("addSize", { size })}
      </button>
      {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </>
  );
}
