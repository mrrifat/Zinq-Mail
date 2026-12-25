"use client";

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Search } from "lucide-react";

export interface ZinqSelectOption {
  value: string;
  label: string;
  /** Small second line that explains the choice. */
  description?: string;
  /** Shown before the label, in the list and on the closed button. */
  icon?: React.ReactNode;
  /** For options that show what they do, such as a font name in its own font. */
  labelStyle?: React.CSSProperties;
  disabled?: boolean;
}

interface ZinqSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ZinqSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  /** sm: Settings fields. field: the rounder 36px fields on booking and admin pages. mini: toolbars. */
  size?: "mini" | "xs" | "sm" | "field" | "md";
  align?: "left" | "right";
  className?: string;
  menuClassName?: string;
  "aria-label"?: string;
  id?: string;
}

const SIZE_CLASSES: Record<NonNullable<ZinqSelectProps["size"]>, string> = {
  mini: "h-7 px-2 text-[12px] rounded-lg gap-1 bg-transparent text-[var(--env-muted)]",
  xs: "min-h-8 px-2.5 py-1 text-[13px] rounded-lg gap-1.5 bg-[var(--env-card-bg)]",
  sm: "min-h-[44px] sm:min-h-9 px-3 py-1.5 text-sm rounded-lg gap-2 bg-[var(--env-canvas-bg)]",
  field: "h-9 px-3 text-[13px] rounded-xl gap-2 bg-[var(--env-card-bg)]",
  md: "px-3.5 py-2.5 text-sm rounded-xl gap-2 bg-[var(--env-card-bg)]",
};

/** Lists longer than this get a search box. */
const SEARCH_FROM = 10;
const GAP = 6;
const EDGE = 8;

/**
 * The one dropdown for picking from a list; never use a native <select>.
 * The list opens in the browser's top layer, so scrolling panels and dialogs can't cut it off,
 * and it opens upwards when there is no room below.
 */
export function ZinqSelect({
  value,
  onChange,
  options,
  placeholder = "Select…",
  disabled = false,
  size = "sm",
  align = "left",
  className = "",
  menuClassName = "",
  "aria-label": ariaLabel,
  id,
}: ZinqSelectProps) {
  const t = useTranslations("webmail");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const listboxId = useId();

  const selected = options.find((o) => o.value === value);
  const searchable = options.length > SEARCH_FROM;
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? options.filter((o) => `${o.label} ${o.description || ""}`.toLowerCase().includes(needle))
    : options;

  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const button = buttonRef.current;
    if (!menu || !button) return;
    // Older browsers have no top layer; the fixed position still works there.
    if (typeof menu.showPopover === "function" && !menu.matches(":popover-open")) menu.showPopover();

    const place = () => {
      const r = button.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return setOpen(false);
      const below = window.innerHeight - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      menu.style.minWidth = `${Math.min(r.width, window.innerWidth - EDGE * 2)}px`;
      menu.style.maxHeight = "";
      const up = below < Math.min(menu.offsetHeight, 240) && above > below;
      menu.style.maxHeight = `${Math.min(340, Math.max(120, up ? above : below))}px`;
      menu.style.top = up ? "auto" : `${r.bottom + GAP}px`;
      menu.style.bottom = up ? `${window.innerHeight - r.top + GAP}px` : "auto";
      const left = align === "right" ? r.right - menu.offsetWidth : r.left;
      menu.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - menu.offsetWidth - EDGE))}px`;
    };
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && menu.contains(e.target))) place();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open, align]);

  // On phones the keyboard would cover the list, so the search box waits for a tap there.
  useEffect(() => {
    if (open && searchable && window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus({ preventScroll: true });
  }, [open, searchable]);

  // Scrolls only the list, never the page behind it.
  useEffect(() => {
    const list = listRef.current;
    const row = list?.children[activeIndex] as HTMLElement | undefined;
    if (!open || !list || !row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  }, [open, activeIndex]);

  function openList() {
    setQuery("");
    const current = options.findIndex((o) => o.value === value && !o.disabled);
    setActiveIndex(current >= 0 ? current : options.findIndex((o) => !o.disabled));
    setOpen(true);
  }

  function close() {
    if (document.activeElement === searchRef.current) buttonRef.current?.focus();
    setOpen(false);
  }

  function choose(opt: ZinqSelectOption) {
    if (opt.disabled) return;
    close();
    onChange(opt.value);
  }

  /** The nearest option that can be picked, from `start` going `step` at a time. */
  function moveTo(start: number, step: 1 | -1) {
    const n = shown.length;
    for (let i = 0; i < n; i++) {
      const at = (((start + i * step) % n) + n) % n;
      if (!shown[at].disabled) return setActiveIndex(at);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (disabled || e.nativeEvent.isComposing) return;
    const inSearch = e.target === searchRef.current;
    if (!open) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      openList();
    } else if (e.key === "Escape") close();
    else if (e.key === "Tab") return close();
    else if (e.key === "ArrowDown") moveTo(activeIndex + 1, 1);
    else if (e.key === "ArrowUp") moveTo(activeIndex < 0 ? shown.length - 1 : activeIndex - 1, -1);
    else if (e.key === "Home" && !inSearch) moveTo(0, 1);
    else if (e.key === "End" && !inSearch) moveTo(shown.length - 1, -1);
    else if (e.key === "Enter" || (e.key === " " && !inSearch)) {
      if (shown[activeIndex]) choose(shown[activeIndex]);
    } else if (!inSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Typing the first letters jumps to that option.
      const now = e.timeStamp;
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const hit = shown.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) setActiveIndex(hit);
    } else {
      // Typing in the search box: keep the app's one-key shortcuts out of it.
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    // Escape closes this list only, not the dialog around it.
    e.nativeEvent.stopImmediatePropagation();
  }

  const activeId = open && shown[activeIndex] ? `${listboxId}-${activeIndex}` : undefined;

  return (
    <div ref={rootRef} className={`relative ${className}`} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel}: ${selected ? selected.label : placeholder}` : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeId}
        onClick={() => (open ? close() : openList())}
        className={`zq-select flex w-full items-center justify-between text-left ${SIZE_CLASSES[size]}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.icon && <span className="zq-menu-icon">{selected.icon}</span>}
          <span className={`truncate ${selected ? "" : "text-[var(--env-muted)]"}`} style={selected?.labelStyle}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          strokeWidth={1.75}
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-[var(--env-muted)] transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          popover="manual"
          // A <label> around the field would otherwise pass the click on and open the list again.
          onClick={(e) => e.preventDefault()}
          className={`zq-menu zq-menu-floating zinq-popover flex flex-col ${menuClassName}`}
        >
          {searchable && (
            <div className="zq-menu-search">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--env-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listboxId}
                aria-activedescendant={activeId}
                aria-label={t("search")}
                placeholder={t("search")}
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--env-muted)]"
              />
            </div>
          )}
          <div ref={listRef} id={listboxId} role="listbox" aria-label={ariaLabel} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {shown.map((opt, idx) => (
              <button
                key={opt.value}
                id={`${listboxId}-${idx}`}
                type="button"
                role="option"
                tabIndex={-1}
                disabled={opt.disabled}
                aria-selected={opt.value === value}
                data-active={idx === activeIndex || undefined}
                onMouseMove={() => {
                  if (idx !== activeIndex) setActiveIndex(idx);
                }}
                // Keeps focus (and a text selection in compose) where it was.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(opt)}
                className="zq-menu-item"
              >
                {opt.icon && <span className="zq-menu-icon">{opt.icon}</span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate" style={opt.labelStyle}>{opt.label}</span>
                  {opt.description && <span className="zq-menu-note">{opt.description}</span>}
                </span>
                <Check
                  strokeWidth={2.25}
                  aria-hidden="true"
                  className={`h-3.5 w-3.5 shrink-0 text-[var(--env-accent-ink)] ${opt.value === value ? "" : "invisible"}`}
                />
              </button>
            ))}
          </div>
          {shown.length === 0 && <p className="px-2.5 py-3 text-[13px] text-[var(--env-muted)]">{t("noResults")}</p>}
        </div>
      )}
    </div>
  );
}
