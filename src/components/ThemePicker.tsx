"use client";

import React, { useState } from "react";
import { Palette, Check } from "lucide-react";
import { ENVELO_THEMES, type ThemeId } from "@/lib/themes";

interface ThemePickerProps {
  currentTheme: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  placement?: "top-right" | "bottom-left";
  variant?: "dark" | "light";
}

export function ThemePicker({
  currentTheme,
  onSelectTheme,
  placement = "top-right",
  variant = "light",
}: ThemePickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
          variant === "dark"
            ? "bg-white/10 hover:bg-white/15 text-white border border-white/15"
            : "bg-[var(--env-card-bg)] border border-[var(--env-card-border)] text-slate-700 dark:text-zinc-200 hover:opacity-90"
        }`}
        title="Switch Envelo Theme"
      >
        <Palette className="h-3.5 w-3.5" style={{ color: "var(--env-accent)" }} />
        <span className="hidden sm:inline">
          {ENVELO_THEMES.find((t) => t.id === currentTheme)?.name || "Themes"}
        </span>
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />
          <div
            className={`absolute z-50 w-72 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl p-3 space-y-1.5 ${
              placement === "bottom-left"
                ? "bottom-full left-0 mb-2"
                : "top-full right-0 mt-2"
            }`}
          >
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
              Envelo Studio Themes
            </div>

            {ENVELO_THEMES.map((theme) => {
              const active = theme.id === currentTheme;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => {
                    onSelectTheme(theme.id);
                    setOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                    active
                      ? "bg-slate-100 dark:bg-zinc-800"
                      : "hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* 3-dot palette swatch */}
                    <div className="flex -space-x-1 shrink-0">
                      {theme.swatches.map((hex, i) => (
                        <span
                          key={i}
                          style={{ backgroundColor: hex }}
                          className="h-4 w-4 rounded-full border border-white dark:border-zinc-900 shadow-xs"
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {theme.name}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {theme.tagline}
                      </div>
                    </div>
                  </div>
                  {active && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--env-accent)" }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
