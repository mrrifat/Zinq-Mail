"use client";

import { useEffect, useRef, useState } from "react";

const SHOW_DELAY_MS = 120;

type Hint = { text: string; x: number; y: number; below: boolean };

/**
 * Quick, on-theme labels for buttons. Any element with a `title` (or
 * `data-hint`, or an icon button's `aria-label`) shows its label shortly after the pointer rests on it, instead
 * of the browser's slow grey tooltip. The title is moved to `data-hint` while
 * hovered so the browser's own tooltip never appears on top.
 */
export function HoverHints() {
  const [hint, setHint] = useState<Hint | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (window.matchMedia("(hover: none)").matches) return;

    const clear = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      current.current = null;
      setHint(null);
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const target = e.target as Element | null;
      let el = target?.closest?.("[title], [data-hint], button[aria-label], a[aria-label], [role=button][aria-label]") as HTMLElement | null;
      // An aria-label alone counts only on icon buttons, which show no words.
      if (el && !el.matches("[title], [data-hint]") && (el.textContent || "").trim()) el = null;
      if (el === current.current) return;
      clear();
      if (!el) return;
      const title = el.getAttribute("title");
      if (title) {
        el.setAttribute("data-hint", title);
        el.removeAttribute("title");
      }
      const text = (el.getAttribute("data-hint") || el.getAttribute("aria-label") || "").trim();
      // Leave text fields and long notes to the page itself.
      if (!text || text.length > 120 || el.matches("input, textarea, select, iframe, [contenteditable]")) return;
      current.current = el;
      timer.current = setTimeout(() => {
        if (current.current !== el || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const below = r.bottom + 40 < window.innerHeight;
        setHint({ text, x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below });
      }, SHOW_DELAY_MS);
    };

    const onOut = (e: PointerEvent) => {
      const el = current.current;
      if (!el) return;
      const to = e.relatedTarget as Node | null;
      if (to && el.contains(to)) return;
      clear();
    };

    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerout", onOut, true);
    document.addEventListener("pointerdown", clear, true);
    document.addEventListener("keydown", clear, true);
    window.addEventListener("scroll", clear, true);
    window.addEventListener("blur", clear);
    return () => {
      clear();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerout", onOut, true);
      document.removeEventListener("pointerdown", clear, true);
      document.removeEventListener("keydown", clear, true);
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("blur", clear);
    };
  }, []);

  if (!hint) return null;
  // Keep short labels near screen edges fully on screen.
  const left = Math.min(Math.max(hint.x, 72), window.innerWidth - 72);
  return (
    <div
      role="tooltip"
      className="zq-hint pointer-events-none fixed z-[1000] max-w-[260px] whitespace-nowrap rounded-lg px-2.5 py-1 font-sans text-xs font-medium"
      style={{
        left,
        top: hint.y,
        transform: `translate(-50%, ${hint.below ? "0" : "-100%"})`,
      }}
    >
      {hint.text}
    </div>
  );
}
