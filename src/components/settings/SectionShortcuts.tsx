"use client";

import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

const SHORTCUTS = [
  { key: "j / ↓", desc: "Move to next conversation" },
  { key: "k / ↑", desc: "Move to previous conversation" },
  { key: "c", desc: "Compose a new message" },
  { key: "r", desc: "Reply to selected message" },
  { key: "e", desc: "Archive selected message" },
  { key: "#", desc: "Move selected message to Trash" },
  { key: "/", desc: "Focus search bar" },
  { key: "Esc", desc: "Close composer or popover" },
];

export function SectionShortcuts({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Keyboard shortcuts"
        description="Navigate folders, read mail, and compose faster using single-key shortcuts."
      />

      <SettingCard title="Shortcut controls">
        <SettingRow
          label="Enable keyboard shortcuts"
          description="Allow single-key navigation when not typing in an input."
          htmlFor="toggle-shortcuts"
        >
          <ToggleSwitch
            id="toggle-shortcuts"
            label="Enable keyboard shortcuts"
            checked={prefs.shortcutsEnabled}
            onChange={(val) => onChange({ shortcutsEnabled: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Reference"
        description="Available shortcuts across the inbox."
      >
        {SHORTCUTS.map((s) => (
          <div
            key={s.key}
            className="py-2.5 flex items-center justify-between gap-3 text-xs"
          >
            <span className="text-[#374151] dark:text-[#D1D5DB]">{s.desc}</span>
            <kbd
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="rounded border px-2 py-0.5 font-mono text-[11px] font-semibold"
            >
              {s.key}
            </kbd>
          </div>
        ))}
      </SettingCard>
    </div>
  );
}
