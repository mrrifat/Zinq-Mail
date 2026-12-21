"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  applyStarlightAppearance,
  paletteForThemeId,
  isThemeDark,
  type StarlightMode,
  type StarlightPalette,
  type ThemeId,
} from "@/lib/themes";
import type { UserPreferences } from "@/lib/settings/preferences";
import { AppearanceControls } from "@/components/AppearanceControls";
import { SectionHeader } from "./SettingsUi";

export function SectionAppearance({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const t = useTranslations("settings");
  const mode: StarlightMode = prefs.followSystemDark ? "system" : isThemeDark(prefs.themeId as ThemeId) ? "dark" : "light";
  const [textSize, setTextSize] = useState<"small" | "default" | "large">(() => {
    if (typeof window === "undefined") return "default";
    const saved = localStorage.getItem("zinq_text_size");
    if (saved === "small" || saved === "large") return saved;
    if (saved === "xlarge") return "large";
    return "default";
  });
  const palette: StarlightPalette = paletteForThemeId(prefs.themeId as ThemeId);

  function handleMode(next: StarlightMode) {
    const themeId = applyStarlightAppearance(palette, next);
    onChange({ themeId, followSystemDark: next === "system" });
  }

  function handlePalette(next: StarlightPalette) {
    const themeId = applyStarlightAppearance(next, mode);
    onChange({ themeId, followSystemDark: mode === "system" });
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t("appearance")}
        description={t("coloursLightOrDarkAnd")}
      />

      <div className="max-w-md">
        <AppearanceControls
          motion={prefs.motion}
          onChangeMotion={(motion) => onChange({ motion })}
          mode={mode}
          palette={palette}
          density={prefs.density}
          textSize={textSize}
          onChangeMode={handleMode}
          onChangePalette={handlePalette}
          onChangeDensity={(density) => {
            localStorage.setItem("zinq_density", density);
            onChange({ density });
          }}
          onChangeTextSize={(sz) => {
            localStorage.setItem("zinq_text_size", sz);
            setTextSize(sz);
          }}
        />
      </div>
    </div>
  );
}
