"use client";

import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

export function SectionNotifications({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  async function handleDesktopToggle(next: boolean) {
    if (
      next &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore browser denial
      }
    }
    onChange({ desktopNotifications: next });
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Notifications"
        description="Choose when Zinq Mail alerts you about incoming messages."
      />

      <SettingCard
        title="Desktop & sound alerts"
        description="Manage browser notifications and audio chimes while webmail is open."
      >
        <SettingRow
          label="Desktop notifications"
          description="Show a system notification when new mail arrives."
          htmlFor="toggle-desktop-notif"
        >
          <ToggleSwitch
            id="toggle-desktop-notif"
            label="Desktop notifications"
            checked={prefs.desktopNotifications}
            onChange={(val) => void handleDesktopToggle(val)}
          />
        </SettingRow>

        <SettingRow
          label="Notification sound"
          description="Play a subtle chime for incoming messages."
          htmlFor="toggle-notif-sound"
        >
          <ToggleSwitch
            id="toggle-notif-sound"
            label="Notification sound"
            checked={prefs.notificationSound}
            onChange={(val) => onChange({ notificationSound: val })}
          />
        </SettingRow>

        <SettingRow
          label="Notify me for"
          description="Limit alerts to high-priority messages or receive all inbox mail."
        >
          <SegmentedControl
            ariaLabel="Notification scope"
            value={prefs.notifyScope}
            onChange={(val) => onChange({ notifyScope: val })}
            options={[
              { value: "all", label: "All mail" },
              { value: "important", label: "Important only" },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Email digests"
        description="Receive a summary of unread conversations."
      >
        <SettingRow
          label="Daily digest email"
          description="Send a morning summary of unread inbox messages."
          htmlFor="toggle-daily-digest"
        >
          <ToggleSwitch
            id="toggle-daily-digest"
            label="Daily digest email"
            checked={prefs.dailyDigest}
            onChange={(val) => onChange({ dailyDigest: val })}
          />
        </SettingRow>
      </SettingCard>
    </div>
  );
}
