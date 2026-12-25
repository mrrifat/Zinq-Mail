"use client";

import { useEffect, useState } from "react";
import { ERROR_NOTICE_EVENT } from "@/lib/client-request";

const VISIBLE_MS = 6000;

/** The error line at the bottom of the page for a button that did not work. */
export function ErrorNotice() {
  const [notice, setNotice] = useState<{ text: string } | null>(null);

  useEffect(() => {
    const onError = (e: Event) => setNotice({ text: String((e as CustomEvent).detail || "") });
    window.addEventListener(ERROR_NOTICE_EVENT, onError);
    return () => window.removeEventListener(ERROR_NOTICE_EVENT, onError);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice?.text) return null;
  return (
    <div
      role="alert"
      className="zinq-toast fixed bottom-20 md:bottom-5 left-5 z-[70] max-w-[calc(100vw-2.5rem)] px-4 py-2.5 rounded-xl bg-[var(--env-toast-bg)] text-[var(--env-toast-fg)] text-xs font-medium shadow-lg"
    >
      {notice.text}
    </div>
  );
}
