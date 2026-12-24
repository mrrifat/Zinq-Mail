"use client";

import { showDay } from "@/lib/date-display";
import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { sendRequest } from "@/lib/client-request";

interface PauseStatus {
  paused: boolean;
  scope?: "org" | "user";
  kind?: string;
  reason?: string;
  pausedAt?: string;
  automatic?: boolean;
  canAppeal?: boolean;
  appeal?: { at: string } | null;
}

const btnSecondary =
  "inline-flex items-center justify-center h-8 px-3 rounded-full border border-[var(--env-card-border,#E5E7EB)] bg-[var(--env-card-bg,#fff)] text-[var(--env-text,#111827)] hover:bg-[var(--env-row-hover,#F3F4F6)] text-[13px] font-medium transition cursor-pointer disabled:opacity-50";

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? showDay(d, { day: "numeric", month: "short" }) : "";
}

/**
 * Shown while outgoing mail is paused (automatically or by Zinq staff):
 * why, what still works, and a way to ask for a review. Not dismissable:
 * it goes away when sending is back on.
 * "bar" sits above the message list in webmail; "card" is for Admin > Overview.
 */
export function SendingPausedBanner({ variant = "bar" }: { variant?: "bar" | "card" }) {
  const [status, setStatus] = useState<PauseStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const load = () =>
      fetch("/api/sending-pause")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => active && d && setStatus(d))
        .catch(() => {});
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  if (!status?.paused) return null;

  async function send() {
    setBusy(true);
    setError("");
    try {
      const r = await sendRequest("/api/sending-pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error || "We couldn't send your request. Email support@zinqmail.com instead.");
        return;
      }
      setStatus((s) => (s ? { ...s, appeal: { at: new Date().toISOString() } } : s));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  const who = status.scope === "org" ? "your organisation" : "your account";
  const action = status.appeal ? (
    <span className="text-[13px] text-[var(--env-muted,#4B5563)]">
      Review requested {fmtDate(status.appeal.at)}. We&apos;ll email you.
    </span>
  ) : status.canAppeal ? (
    !open && (
      <button type="button" className={btnSecondary} onClick={() => setOpen(true)}>
        Ask for a review
      </button>
    )
  ) : (
    <span className="text-[13px] text-[var(--env-muted,#4B5563)]">Ask an owner or admin to request a review.</span>
  );

  const form = open && (
    <div className="mt-3 space-y-2 max-w-xl">
      <label className="block">
        <span className="block text-[12.5px] font-medium mb-1">What happened, and what have you changed?</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          maxLength={3000}
          placeholder="For example: a contact list was out of date. We removed the old addresses."
          className="w-full px-3 py-2 rounded-lg border border-[var(--env-card-border,#E5E7EB)] bg-[var(--env-card-bg,#fff)] text-[13px] text-[var(--env-text,#111827)] placeholder:text-[var(--env-muted,#6B7280)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent,#C94A1E)]/20"
        />
      </label>
      {error && <p className="text-[12.5px] text-[#B42318] dark:text-[#FDA29B]">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={btnSecondary} disabled={busy || message.trim().length < 20} onClick={send}>
          {busy ? "Sending..." : "Send request"}
        </button>
        <button
          type="button"
          className="h-8 px-3 text-[13px] text-[var(--env-muted,#4B5563)] hover:text-[var(--env-text,#111827)] cursor-pointer"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  if (variant === "card") {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-[#FECDCA] dark:border-[#5C2620] bg-[#FEF3F2] dark:bg-[#3A1512]/60 text-[var(--env-text,#111827)] p-4"
      >
        <div className="flex flex-wrap items-start gap-3 justify-between">
          <div className="flex items-start gap-3 min-w-0 flex-1 basis-[16rem]">
            <AlertTriangle className="h-5 w-5 mt-0.5 shrink-0 text-[#B42318] dark:text-[#FDA29B]" strokeWidth={1.75} />
            <div className="min-w-0">
              <div className="text-[14px] font-semibold">Sending is paused for {who}</div>
              <p className="text-[13px] text-[var(--env-muted,#4B5563)] mt-0.5">
                {status.reason} Incoming mail still arrives.
              </p>
            </div>
          </div>
          <div className="shrink-0">{action}</div>
        </div>
        {form && <div className="pl-8">{form}</div>}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="px-3 py-2.5 border-b bg-[#FEF3F2] border-[#FECDCA] dark:bg-[#3A1512]/60 dark:border-[#5C2620] text-[13px] text-[var(--env-text,#111827)]"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-[#B42318] dark:text-[#FDA29B]" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <div className="font-medium">Sending is paused for {who}</div>
          <p className="text-[var(--env-muted,#4B5563)] mt-0.5 leading-relaxed">{status.reason} Incoming mail still arrives.</p>
          {!open && <div className="mt-2">{action}</div>}
        </div>
      </div>
      {form && <div className="pl-6">{form}</div>}
    </div>
  );
}
