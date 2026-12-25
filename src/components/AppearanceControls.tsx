"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import type { MotionPreference } from "@/lib/motion";
import { companyColourOn, setCompanyColourOn, storedCompany } from "@/lib/company-look";
import { ToggleSwitch } from "@/components/settings/SettingsUi";
import {
  isPureBlack,
  setPureBlack,
  STARLIGHT_PALETTES,
  type StarlightMode,
  type StarlightPalette,
} from "@/lib/themes";

export const STARLIGHT_MODES: Array<{ id: StarlightMode; label: string }> = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

export const STARLIGHT_DENSITIES = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
] as const;

export const STARLIGHT_TEXT_SIZES = [
  { id: "small", label: "Small" },
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
] as const;

export function StarlightSegmented<T extends string>({
  label,
  value,
  options,
  onChange,
  showLabel = true,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ id: T; label: string }>;
  onChange: (next: T) => void;
  showLabel?: boolean;
}) {
  return (
    <div className="min-w-0">
      {showLabel && (
        <p className="mb-2 text-[13px] font-medium text-[var(--sl-muted-fg)]">
          {label}
        </p>
      )}
      <div
        role="radiogroup"
        aria-label={label}
        style={{ backgroundColor: "var(--sl-muted)" }}
        className="flex rounded-full p-1"
      >
        {options.map((option) => {
          const active = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const index = options.findIndex((item) => item.id === value);
                const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (index + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + options.length) % options.length;
                onChange(options[next].id);
                const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button");
                buttons?.[next]?.focus();
              }}
              onClick={() => onChange(option.id)}
              style={
                active
                  ? {
                      backgroundColor: "var(--sl-card)",
                      color: "var(--sl-fg)",
                      boxShadow: "var(--sl-shadow-soft)",
                    }
                  : { color: "var(--sl-muted-fg)" }
              }
              className="h-8 min-w-0 flex-auto truncate rounded-full px-2.5 text-[13px] font-medium transition duration-200 cursor-pointer hover:text-[var(--sl-fg)]"
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AppearanceControls({
  mode,
  palette,
  density,
  textSize,
  onChangeMode,
  onChangePalette,
  onChangeDensity,
  onChangeTextSize,
  motion,
  onChangeMotion,
}: {
  motion: MotionPreference;
  onChangeMotion: (motion: MotionPreference) => void;
  mode: StarlightMode;
  palette: StarlightPalette;
  density: "comfortable" | "compact";
  textSize: "small" | "default" | "large" | "larger" | "xlarge";
  onChangeMode: (mode: StarlightMode) => void;
  onChangePalette: (palette: StarlightPalette) => void;
  onChangeDensity: (density: "comfortable" | "compact") => void;
  onChangeTextSize: (size: "small" | "default" | "large") => void;
}) {
  const t = useTranslations("appearance");
  const [company] = useState(storedCompany);
  const [companyOn, setCompanyOn] = useState(companyColourOn);
  const [black, setBlack] = useState(isPureBlack);
  const themes = [...(company ? [{ id: "company" as const, label: t("company") }] : []), ...STARLIGHT_PALETTES.map(({ id }) => ({ id, label: t(`palettes.${id}`) }))];

  function pickTheme(id: StarlightPalette | "company") {
    setCompanyColourOn(id === "company");
    setCompanyOn(id === "company");
    // The company colour sits on top of the person's own choice, which stays saved underneath.
    onChangePalette(id === "company" ? palette : id);
  }

  const normalizedSize = textSize === "larger" || textSize === "xlarge" ? "large" : textSize;

  return (
    <div className="flex flex-col gap-4">
      <StarlightSegmented
        label={t("mode")}
        value={mode}
        options={STARLIGHT_MODES.map(({ id }) => ({ id, label: t(`modes.${id}`) }))}
        onChange={onChangeMode}
      />

      {mode !== "light" && (
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-[var(--sl-fg)]">{t("pureBlack")}</p>
            <p className="text-xs leading-5 text-[var(--sl-muted-fg)]">{t("pureBlackHelp")}</p>
          </div>
          <ToggleSwitch
            label={t("pureBlack")}
            checked={black}
            onChange={(next) => {
              setPureBlack(next);
              setBlack(next);
            }}
          />
        </div>
      )}

      <div>
        <p className="mb-2 text-[13px] font-medium text-[var(--sl-muted-fg)]">
          {t("theme")}
        </p>
        <div role="radiogroup" aria-label={t("theme")} className="grid grid-cols-3 gap-2">
          {themes.map((item) => {
            const active = item.id === (companyOn ? "company" : palette);
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-palette={item.id}
                onClick={() => pickTheme(item.id)}
                style={
                  active
                    ? {
                        backgroundColor: "var(--sl-selected)",
                        boxShadow: "0 0 0 2px var(--sl-primary)",
                      }
                    : undefined
                }
                className="group flex flex-col gap-1.5 rounded-2xl p-1.5 text-left transition duration-200 hover:bg-[var(--sl-accent)] active:scale-95 cursor-pointer"
              >
                <span
                  style={{
                    backgroundColor: "var(--sl-canvas)",
                    borderColor: "var(--sl-border)",
                  }}
                  className="flex h-12 items-end gap-1.5 overflow-hidden rounded-xl border p-1.5"
                >
                  <span
                    style={{
                      backgroundColor: "var(--sl-card)",
                      boxShadow: "var(--sl-shadow-soft)",
                    }}
                    className="flex h-full flex-1 flex-col justify-center gap-1 rounded-md px-1.5"
                  >
                    <span
                      style={{ backgroundColor: "var(--sl-muted)" }}
                      className="h-1 w-full rounded-full"
                    />
                    <span
                      style={{ backgroundColor: "var(--sl-selected)" }}
                      className="h-1 w-2/3 rounded-full"
                    />
                  </span>
                  <span className="sl-bg-brand size-4 shrink-0 rounded-full transition-transform duration-200 group-hover:scale-110" />
                </span>
                <span className="px-1 text-[13px] font-medium text-[var(--sl-fg)]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <StarlightSegmented
        label={t("density")}
        value={density}
        options={STARLIGHT_DENSITIES.map(({ id }) => ({ id, label: t(`densities.${id}`) }))}
        onChange={onChangeDensity}
      />

      <StarlightSegmented
        label={t("textSize")}
        value={normalizedSize}
        options={STARLIGHT_TEXT_SIZES.map(({ id }) => ({ id, label: t(`textSizes.${id}`) }))}
        onChange={onChangeTextSize}
      />

      <div>
        <label htmlFor="zinq-motion" className="mb-2 block text-[13px] font-medium text-[var(--sl-muted-fg)]">Motion</label>
        <select id="zinq-motion" value={motion} onChange={(event) => onChangeMotion(event.target.value as MotionPreference)}
          className="h-10 w-full rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-sm text-[var(--env-text)] zinq-input-focus">
          <option value="system">Follow device preference</option>
          <option value="subtle">Subtle</option>
          <option value="off">Off</option>
        </select>
        <p className="mt-2 text-xs leading-5 text-[var(--sl-muted-fg)]">{motion === "off" ? "No sliding, scaling or decorative animation. Status indicators remain visible." : motion === "subtle" ? "Brief, gentle transitions. No bouncing or animated backgrounds." : "Respects your device’s reduced-motion setting."}</p>
      </div>
    </div>
  );
}
