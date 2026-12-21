"use client";

import { useTranslations } from "next-intl";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";
import { SHORTCUTS } from "@/lib/mail/shortcuts";



export function SectionShortcuts({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const t = useTranslations("settings");
  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("keyboardShortcuts")}
        description={t("moveThroughYourInboxWith")}
      />

      <SettingCard title={t("shortcuts")}>
        <SettingRow
          label={t("enableKeyboardShortcuts")}
          description={t("turnThisOffIfYou")}
          htmlFor="toggle-shortcuts"
        >
          <ToggleSwitch
            id="toggle-shortcuts"
            label={t("enableKeyboardShortcuts")}
            checked={prefs.shortcutsEnabled}
            onChange={(val) => onChange({ shortcutsEnabled: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title={t("allShortcuts")}
      >
        {SHORTCUTS.map((s) => (
          <div
            key={s.keys}
            className={`py-2.5 flex items-center justify-between gap-3 text-sm transition-opacity ${
              prefs.shortcutsEnabled ? "" : "opacity-50"
            }`}
          >
            <span className="text-[var(--env-text)]">{s.desc}</span>
            <kbd className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-[var(--env-card-border)] border-b-2 bg-[var(--env-canvas-bg)] px-2 text-xs font-semibold text-[var(--env-text)]">
              {s.keys}
            </kbd>
          </div>
        ))}
      </SettingCard>
    </div>
  );
}
