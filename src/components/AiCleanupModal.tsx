"use client";

import React, { useEffect, useState } from "react";
import { X, Sparkles, MailX, Trash2, Archive } from "lucide-react";

interface NewsletterItem {
  from_email: string;
  from_name: string;
  count: number;
  unsubscribe_url: string;
  latest_subject: string;
  latest_at: string;
}

export function AiCleanupModal({
  onClose,
  onCleaned,
}: {
  onClose: () => void;
  onCleaned: (msg: string) => void;
}) {
  const [items, setItems] = useState<NewsletterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyEmail, setBusyEmail] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/ai/cleanup")
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (active && d) setItems(d.newsletters || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCleanup(
    item: NewsletterItem,
    action: "archive" | "trash"
  ) {
    setBusyEmail(item.from_email);
    try {
      const res = await fetch("/api/ai/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromEmail: item.from_email,
          unsubscribeUrl: item.unsubscribe_url,
          action,
        }),
      });
      if (res.ok) {
        const d = await res.json();
        setItems((prev) =>
          prev.filter((i) => i.from_email !== item.from_email)
        );
        onCleaned(
          `Unsubscribed & moved ${d.cleanedCount} message(s) from ${item.from_email} to ${action}`
        );
      }
    } finally {
      setBusyEmail("");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden text-slate-900 dark:text-zinc-100"
      >
        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="px-5 py-3.5 border-b flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--env-accent-ink)]" />
            <h2 className="font-[family-name:var(--font-display)] text-sm sm:text-base font-semibold tracking-tight">
              AI Newsletter &amp; Bulk Cleanup
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            aria-label="Close AI cleanup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--env-card-border)]">
          {loading ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              Scanning inbox for newsletters and bulk senders...
            </div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">
              No newsletters or bulk subscriptions detected in your inbox.
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.from_email}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold truncate">
                      {item.from_name || item.from_email}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[11px] font-medium">
                      {item.count} email(s)
                    </span>
                  </div>
                  <div className="text-xs font-mono text-zinc-500 truncate">
                    {item.from_email}
                  </div>
                  <div className="text-xs text-zinc-500 truncate mt-0.5">
                    Latest: {item.latest_subject}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyEmail === item.from_email}
                    onClick={() => void handleCleanup(item, "archive")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Archive
                  </button>
                  <button
                    type="button"
                    disabled={busyEmail === item.from_email}
                    onClick={() => void handleCleanup(item, "trash")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {item.unsubscribe_url ? (
                      <MailX className="w-3.5 h-3.5" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    {item.unsubscribe_url ? "Unsubscribe & Trash" : "Trash All"}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
