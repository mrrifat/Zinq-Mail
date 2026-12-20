"use client";

import React, { useEffect, useState } from "react";
import { X, MailX, Trash2, Archive, Inbox } from "lucide-react";
import { SenderAvatar } from "@/components/SenderAvatar";
import { buttonClass } from "@/components/settings/SettingsUi";

interface NewsletterItem {
  from_email: string;
  from_name: string;
  count: number;
  unsubscribe_url: string;
  latest_subject: string;
  latest_at: string;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleCleanup(
    item: NewsletterItem,
    action: "archive" | "trash",
    unsubscribe: boolean
  ) {
    setBusyEmail(item.from_email);
    try {
      const res = await fetch("/api/ai/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromEmail: item.from_email,
          unsubscribeUrl: unsubscribe ? item.unsubscribe_url : "",
          action,
        }),
      });
      if (res.ok) {
        const d = (await res.json()) as { cleanedCount: number; unsubscribedHttp: boolean };
        setItems((prev) => prev.filter((i) => i.from_email !== item.from_email));
        const who = item.from_name || item.from_email;
        const moved =
          action === "archive"
            ? `Archived ${plural(d.cleanedCount, "email")} from ${who}`
            : `Moved ${plural(d.cleanedCount, "email")} from ${who} to Trash`;
        onCleaned(d.unsubscribedHttp ? `Unsubscribed. ${moved}` : moved);
      }
    } finally {
      setBusyEmail("");
    }
  }

  const total = items.reduce((n, i) => n + i.count, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="zq-cleanup-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: "var(--sl-card, var(--env-card-bg))",
          boxShadow: "var(--sl-shadow-float)",
        }}
        className="zinq-popover w-full max-w-xl max-h-[80vh] flex flex-col rounded-2xl overflow-hidden text-[var(--env-text)] ring-1 ring-[var(--env-card-border)]"
      >
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="zq-cleanup-title" className="text-[17px] font-semibold tracking-[-0.01em]">
              Clean up subscriptions
            </h2>
            <p className="mt-0.5 text-[13px] text-[var(--env-muted)]">
              {loading
                ? "Looking for newsletters and bulk senders in your inbox."
                : items.length === 0
                  ? "Nothing to clean up."
                  : `${plural(items.length, "sender")} with ${plural(total, "email")}. Unsubscribe or tidy them away in one click.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1.5 -mt-1 size-8 shrink-0 flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            aria-label="Close"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-2">
          {loading ? (
            <div className="space-y-1 px-1" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 px-2 py-2.5">
                  <div className="size-9 rounded-full bg-[var(--env-row-hover)] animate-pulse" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-1/3 rounded-full bg-[var(--env-row-hover)] animate-pulse" />
                    <div className="h-3 w-2/3 rounded-full bg-[var(--env-row-hover)] animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <span className="size-11 flex items-center justify-center rounded-full bg-[var(--env-row-hover)] text-[var(--env-muted)]">
                <Inbox className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div className="text-[14px] font-medium">Your inbox is tidy</div>
              <div className="text-[13px] text-[var(--env-muted)]">
                No newsletters or bulk senders found.
              </div>
            </div>
          ) : (
            <ul>
              {items.map((item) => {
                const busy = busyEmail === item.from_email;
                return (
                  <li
                    key={item.from_email}
                    className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-[var(--env-row-hover)] ${
                      busy ? "opacity-50 pointer-events-none" : ""
                    }`}
                  >
                    <SenderAvatar
                      name={item.from_name}
                      email={item.from_email}
                      className="size-9 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="text-[14px] font-medium truncate">
                          {item.from_name || item.from_email}
                        </span>
                        <span className="shrink-0 text-[12px] text-[var(--env-muted)] tabular-nums">
                          {plural(item.count, "email")}
                        </span>
                      </div>
                      <div
                        className="text-[12.5px] text-[var(--env-muted)] truncate"
                        title={`${item.from_email}: ${item.latest_subject}`}
                      >
                        {item.from_name ? `${item.from_email} · ` : ""}
                        {item.latest_subject}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.unsubscribe_url && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCleanup(item, "trash", true)}
                          className={buttonClass("secondary", "sm")}
                          title={`Unsubscribe and move all ${plural(item.count, "email")} to Trash`}
                        >
                          <MailX />
                          Unsubscribe
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCleanup(item, "archive", false)}
                        className="size-8 flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-card-bg)] cursor-pointer transition"
                        title={`Archive all ${plural(item.count, "email")}`}
                        aria-label={`Archive all from ${item.from_name || item.from_email}`}
                      >
                        <Archive className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCleanup(item, "trash", false)}
                        className="size-8 flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition"
                        title={`Move all ${plural(item.count, "email")} to Trash`}
                        aria-label={`Move all from ${item.from_name || item.from_email} to Trash`}
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
