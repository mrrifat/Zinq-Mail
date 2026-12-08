"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface ZinqSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface ZinqSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ZinqSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: "xs" | "sm" | "md";
  align?: "left" | "right";
  className?: string;
  menuClassName?: string;
  "aria-label"?: string;
  id?: string;
}

const SIZE_CLASSES: Record<NonNullable<ZinqSelectProps["size"]>, string> = {
  xs: "px-2.5 py-1.5 text-xs rounded-lg gap-1.5",
  sm: "px-3 py-2 text-sm rounded-lg gap-2",
  md: "px-3.5 py-2.5 text-sm rounded-xl gap-2",
};

/**
 * Themed dropdown matching Zinq Mail's popover menu standard (used in EmailTranslate).
 * Replaces native OS <select> popups across webmail, calendar, admin, and marketing pages.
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
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = prev + 1;
          return next >= options.length ? 0 : next;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = prev - 1;
          return next < 0 ? Math.max(0, options.length - 1) : next;
        });
      } else if (e.key === "Enter" && activeIndex >= 0 && options[activeIndex]) {
        const opt = options[activeIndex];
        if (!opt.disabled) {
          e.preventDefault();
          onChange(opt.value);
          setOpen(false);
        }
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, activeIndex, options, onChange]);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              const idx = options.findIndex((o) => o.value === value);
              setActiveIndex(idx >= 0 ? idx : 0);
            }
            return next;
          });
        }}
        style={{
          backgroundColor: "var(--env-card-bg, #ffffff)",
          borderColor: open
            ? "var(--env-accent, #E8693A)"
            : "var(--env-card-border, #E3E6DE)",
        }}
        className={`flex w-full items-center justify-between border text-left transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--env-accent,#E8693A)]/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${SIZE_CLASSES[size]}`}
      >
        <span className={`truncate ${selected ? "" : "text-[var(--env-muted,#5A6370)]"}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--env-muted,#5A6370)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          style={{
            backgroundColor: "var(--env-card-bg, #ffffff)",
            borderColor: "var(--env-card-border, #E3E6DE)",
          }}
          className={`absolute ${
            align === "right" ? "right-0" : "left-0"
          } top-full z-50 mt-1.5 min-w-full w-max max-w-xs max-h-64 overflow-y-auto rounded-xl border p-1.5 shadow-xl ${menuClassName}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === activeIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                disabled={opt.disabled}
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  setOpen(false);
                }}
                style={
                  isSelected
                    ? {
                        backgroundColor:
                          "color-mix(in srgb, var(--env-accent, #E8693A) 10%, transparent)",
                      }
                    : isHighlighted
                    ? { backgroundColor: "var(--env-row-hover, #F7F8F4)" }
                    : undefined
                }
                className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                  size === "xs" ? "text-xs" : "text-[13px]"
                } ${isSelected ? "font-medium" : ""}`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--env-accent,#E8693A)]" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
