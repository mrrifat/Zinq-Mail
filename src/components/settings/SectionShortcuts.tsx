"use client";

import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

const SHORTCUTS = [
  { key: "j", desc: "Open the next conversation" },
  { key: "k", desc: "Open the previous conversation" },
  { key: "c", desc: "Write a new message" },
  { key: "r", desc: "Reply to the open message" },
  { key: "e", desc: "Archive the open message" },
  { key: "#", desc: "Move the open message to Trash" },
  { key: "/", desc: "Search your mail" },
  { key: "?", desc: "Show this list" },
  { key: "Esc", desc: "Close the message, menu or composer" },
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
        description="Move through your inbox with single keys. They work whenever you're not typing in a box."
      />

      <SettingCard title="Shortcuts">
        <SettingRow
          label="Enable keyboard shortcuts"
          description="Turn this off if you press keys by accident."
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
        title="All shortcuts"
      >
        {SHORTCUTS.map((s) => (
          <div
            key={s.key}
            className={`py-2.5 flex items-center justify-between gap-3 text-sm transition-opacity ${
              prefs.shortcutsEnabled ? "" : "opacity-50"
            }`}
          >
            <span className="text-[var(--env-text)]">{s.desc}</span>
            <kbd className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-[var(--env-card-border)] border-b-2 bg-[var(--env-canvas-bg)] px-2 text-xs font-semibold text-[var(--env-text)]">
              {s.key}
            </kbd>
          </div>
        ))}
      </SettingCard>
    </div>
  );
}
