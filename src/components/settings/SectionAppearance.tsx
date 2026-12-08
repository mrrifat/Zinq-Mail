"use client";

import { useState } from "react";
import { ZINQ_THEMES, type ThemeId } from "@/lib/themes";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

export function SectionAppearance({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const [showAllThemes, setShowAllThemes] = useState(false);
  const visibleThemes = showAllThemes ? ZINQ_THEMES : ZINQ_THEMES.slice(0, 6);
  const currentTheme =
    ZINQ_THEMES.find((t) => t.id === prefs.themeId) || ZINQ_THEMES[0];

  function selectTheme(id: ThemeId) {
    onChange({ themeId: id });
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Appearance"
        description="Choose a color theme, system dark-mode sync, and preview accent tokens."
      />

      <SettingCard
        title="Themes"
        description="Select your preferred light or dark workspace palette."
      >
        <div className="py-2 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleThemes.map((t) => {
              const active = prefs.themeId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTheme(t.id)}
                  style={
                    active
                      ? {
                          borderColor: "var(--env-accent)",
                          backgroundColor: "var(--env-canvas-bg)",
                        }
                      : { borderColor: "var(--env-card-border)" }
                  }
                  className={`rounded-xl border-2 p-3 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)]`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{ backgroundColor: t.swatches[0] }}
                    />
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{ backgroundColor: t.swatches[1] }}
                    />
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{ backgroundColor: t.swatches[2] }}
                    />
                  </div>
                  <div className="text-xs font-semibold">{t.name}</div>
                  <div className="text-[11px] text-[var(--env-muted)]">
                    {t.tagline}
                  </div>
                </button>
              );
            })}
          </div>

          {ZINQ_THEMES.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllThemes((v) => !v)}
              className="text-xs font-medium underline cursor-pointer"
            >
              {showAllThemes
                ? "Show fewer themes"
                : `More themes (${ZINQ_THEMES.length - 6} more)`}
            </button>
          )}
        </div>

        <SettingRow
          label="Follow system dark mode"
          description="Automatically switch between Studio Copper and Midnight Forge based on OS preference."
          htmlFor="toggle-system-dark"
        >
          <ToggleSwitch
            id="toggle-system-dark"
            label="Follow system dark mode"
            checked={prefs.followSystemDark}
            onChange={(val) => onChange({ followSystemDark: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Accent preview"
        description="Live preview of buttons, badges, and active highlights."
      >
        <div
          data-theme={currentTheme.id}
          className="py-2 flex flex-wrap items-center gap-3"
        >
          <span
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold"
          >
            Primary button ({currentTheme.name})
          </span>
          <span
            style={{ backgroundColor: "var(--env-accent-soft)" }}
            className="px-2.5 py-1 rounded-full text-xs font-medium"
          >
            Active badge
          </span>
        </div>
      </SettingCard>
    </div>
  );
}
