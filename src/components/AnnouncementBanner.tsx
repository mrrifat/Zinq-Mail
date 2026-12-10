"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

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
          className={`px-3 py-2 border-b flex items-start justify-between gap-3 text-[13px] ${
            n.level === "incident"
              ? "bg-[#FEF3F2] text-[#912018] border-[#FECDCA] dark:bg-[#3A1512] dark:text-[#FDA29B] dark:border-[#5C2620]"
              : "border-[var(--env-card-border,#E5E7EB)] text-[var(--env-text,#111827)]"
          }`}
        >
          <span>
            <span className="font-medium">{n.level === "incident" ? "Service problem: " : n.level === "maintenance" ? "Planned maintenance: " : ""}</span>
            {n.message}
          </span>
          <button
            type="button"
            onClick={() => dismiss(n.id)}
            title="Close"
            aria-label="Close notice"
            className="h-6 w-6 shrink-0 inline-flex items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </>
  );
}
