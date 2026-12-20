"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface ContextMenuItem {
  key: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  hint?: string;
  danger?: boolean;
  /** Opens a sub-view (snooze times, move picker) instead of closing. */
  keepOpen?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

/**
 * Right-click menu for list rows, at the pointer and kept inside the window.
 * Arrow keys move, Enter picks, Escape or a click outside closes. `children`
 * replaces the item list for a sub-view such as the Move picker.
 */
export function RowContextMenu({
  x,
  y,
  items,
  onClose,
  children,
}: {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    setPos((p) => (p.left === left && p.top === top ? p : { left, top }));
  }, [x, y, children, items.length]);

  useEffect(() => {
    if (!children) ref.current?.querySelector<HTMLButtonElement>("button[role=menuitem]")?.focus();
  }, [children]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    }
    function onScroll(e: Event) {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onClose);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onClose);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  function onMenuKey(e: React.KeyboardEvent) {
    if (children) return;
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>("button[role=menuitem]") || []
    );
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      buttons[(i + 1) % buttons.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
    }
    // Keep the app's single-key shortcuts from firing while the menu is open.
    e.stopPropagation();
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Message actions"
      onKeyDown={onMenuKey}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: pos.left,
        top: pos.top,
        backgroundColor: "var(--env-card-bg)",
        boxShadow: "var(--sl-shadow-float)",
        borderColor: "var(--env-card-border)",
      }}
      className="fixed z-[80] min-w-[220px] max-w-[280px] rounded-xl border p-1 text-[13px] animate-in fade-in zoom-in-95 duration-100"
    >
      {children ? (
        <div className="relative">{children}</div>
      ) : (
        items.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.key}>
              {item.separatorBefore && <div className="my-1 h-px bg-[var(--env-card-border)]" />}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  item.onSelect();
                  if (!item.keepOpen) onClose();
                }}
                className={`w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-left cursor-pointer outline-none focus-visible:bg-[var(--env-row-hover)] hover:bg-[var(--env-row-hover)] ${
                  item.danger ? "text-red-600 dark:text-red-400" : ""
                }`}
              >
                {Icon && <Icon className="h-4 w-4 shrink-0 opacity-70" />}
                <span className="flex-1 truncate">{item.label}</span>
                {item.hint && <kbd className="text-[11px] text-[var(--env-muted)] font-sans">{item.hint}</kbd>}
              </button>
            </div>
          );
        })
      )}
    </div>
  );
}
