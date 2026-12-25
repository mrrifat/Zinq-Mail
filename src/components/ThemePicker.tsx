"use client";

import { useTranslations } from "next-intl";
import React, { useState } from "react";
import { Palette, Check, ChevronDown } from "lucide-react";
import { ZINQ_THEMES, type ThemeId, type ZinqTheme } from "@/lib/themes";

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
  const tr = useTranslations("webmail");
  const [open, setOpen] = useState(false);
  const [showMore, setShowMore] = useState(false);

  const featuredThemes = ZINQ_THEMES.filter((t) => t.featured);
  const extraThemes = ZINQ_THEMES.filter((t) => !t.featured);

  function renderThemeButton(theme: ZinqTheme) {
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
            ? "bg-[var(--env-row-hover)]"
            : "hover:bg-[var(--env-row-hover)]"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex -space-x-1 shrink-0">
            {theme.swatches.map((hex, i) => (
              <span
                key={i}
                style={{ backgroundColor: hex }}
                className="h-4 w-4 rounded-full border border-white shadow-xs"
              />
            ))}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--env-text)] dark:text-white truncate">
              {theme.name}
            </div>
            <div className="text-[10px] text-[var(--env-muted)] truncate">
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
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
          variant === "dark"
            ? "bg-white/10 hover:bg-white/15 text-white border border-white/15"
            : "bg-[var(--env-card-bg)] border border-[var(--env-card-border)] text-[var(--env-text)] hover:opacity-90"
        }`}
        title={tr("switchZinqMailTheme")}
      >
        <Palette className="h-3.5 w-3.5" style={{ color: "var(--env-accent)" }} />
        <span className="hidden sm:inline">
          {ZINQ_THEMES.find((t) => t.id === currentTheme)?.name || tr("themes")}
        </span>
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />
          <div
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className={`zinq-popover absolute z-50 w-72 rounded-xl border shadow-xl p-3 space-y-1.5 max-h-[80vh] overflow-y-auto text-[#11151B] dark:text-[#EEF1EA] ${
              placement === "bottom-left"
                ? "bottom-full left-0 mb-2 origin-bottom-left"
                : "top-full right-0 mt-2 origin-top-right"
            }`}
          >
            <div className="px-2 py-1 text-[12px] font-medium text-[var(--env-muted)]">{tr("zinqMailThemes")}</div>

            {featuredThemes.map(renderThemeButton)}

            {extraThemes.length > 0 && (
              <div className="pt-1 border-t border-[var(--env-card-border)]">
                <button
                  type="button"
                  onClick={() => setShowMore(!showMore)}
                  className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-semibold text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer"
                >
                  <span>{tr("moreThemesLength", { length: extraThemes.length })}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showMore ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {showMore && (
                  <div className="space-y-1 pt-1">
                    {extraThemes.map(renderThemeButton)}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
