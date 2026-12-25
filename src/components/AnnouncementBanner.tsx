"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { AlertTriangle, Megaphone, Wrench, X } from "lucide-react";

interface Notice {
  id: string;
  message: string;
  level: "info" | "maintenance" | "incident";
}

const DISMISS_KEY = "zinq_dismissed_notices";

function dismissedIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]") as string[];
  } catch {
    return [];
  }
}

/** Notices from Zinq Mail (maintenance, incidents) above the message list. */
export function AnnouncementBanner() {
  const tr = useTranslations("webmail");
  const [items, setItems] = useState<Notice[]>([]);

  useEffect(() => {
    let active = true;
    const load = () =>
      fetch("/api/announcements")
        .then((r) => (r.ok ? r.json() : { announcements: [] }))
        .then((d) => {
          if (!active) return;
          const hidden = new Set(dismissedIds());
          setItems(((d.announcements || []) as Notice[]).filter((n) => !hidden.has(n.id)));
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 10 * 60_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  if (items.length === 0) return null;

  function dismiss(id: string) {
    try {
      const ids = [...dismissedIds(), id].slice(-50);
      localStorage.setItem(DISMISS_KEY, JSON.stringify(ids));
    } catch {
      /* hide for this visit only */
    }
    setItems((cur) => cur.filter((n) => n.id !== id));
  }

  return (
    <>
      {items.map((n) => (
        <div
          key={n.id}
          role={n.level === "incident" ? "alert" : "status"}
          className={`mx-2 mt-2 rounded-2xl px-3.5 py-2.5 flex items-start gap-2.5 text-[13px] leading-snug ring-1 ring-inset ${
            n.level === "incident"
              ? "bg-[var(--env-danger)]/10 text-[var(--env-danger)] ring-[var(--env-danger)]/30"
              : n.level === "maintenance"
                ? "bg-[var(--env-warning)]/10 text-[var(--env-warning)] ring-[var(--env-warning)]/30"
                : "bg-[var(--env-accent-soft)] text-[var(--env-text)] ring-[color-mix(in_oklab,var(--env-accent)_30%,transparent)]"
          }`}
        >
          {n.level === "incident" ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : n.level === "maintenance" ? (
            <Wrench className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-[var(--env-accent-ink)]" />
          )}
          <span className="min-w-0 flex-1 break-words">
            <span className="font-semibold">
              {n.level === "incident" ? tr("announcementIncidentPrefix") : n.level === "maintenance" ? tr("announcementMaintenancePrefix") : tr("announcementInfoPrefix")}{" "}
            </span>
            {n.message}
          </span>
          <button
            type="button"
            onClick={() => dismiss(n.id)}
            title={tr("close")}
            aria-label={tr("closeNotice")}
            className="h-6 w-6 shrink-0 inline-flex items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </>
  );
}
