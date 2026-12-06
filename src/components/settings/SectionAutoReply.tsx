"use client";

import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

export function SectionAutoReply({
  enabled,
  subject,
  body,
  onServerChange,
  prefs,
  onPrefsChange,
}: {
  enabled: boolean;
  subject: string;
  body: string;
  onServerChange: (patch: {
    autoReplyEnabled?: boolean;
    autoReplySubject?: string;
    autoReplyBody?: string;
  }) => void;
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
}) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Automatic replies"
        description="Send an automated out-of-office response while you are away (rate-limited to once per sender every 4 days)."
      />

      <SettingCard
        title="Vacation responder"
        description="Enable automatic replies and optionally limit by date range or audience."
      >
        <SettingRow
          label="Turn on automatic replies"
          description="Automatically respond to incoming mail."
          htmlFor="toggle-autoreply"
        >
          <ToggleSwitch
            id="toggle-autoreply"
            label="Turn on automatic replies"
            checked={enabled}
            onChange={(val) => onServerChange({ autoReplyEnabled: val })}
          />
        </SettingRow>

        <SettingRow
          label="Start date (optional)"
          description="Leave blank to start immediately."
          htmlFor="autoreply-start"
        >
          <input
            id="autoreply-start"
            type="date"
            value={prefs.autoReplyStart}
            onChange={(e) => onPrefsChange({ autoReplyStart: e.target.value })}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs font-mono"
          />
        </SettingRow>

        <SettingRow
          label="End date (optional)"
          description="Leave blank until manually disabled."
          htmlFor="autoreply-end"
        >
          <input
            id="autoreply-end"
            type="date"
            value={prefs.autoReplyEnd}
            onChange={(e) => onPrefsChange({ autoReplyEnd: e.target.value })}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs font-mono"
          />
        </SettingRow>

        <SettingRow label="Reply audience">
          <SegmentedControl
            ariaLabel="Automatic reply audience"
            value={prefs.autoReplyAudience}
            onChange={(val) => onPrefsChange({ autoReplyAudience: val })}
            options={[
              { value: "everyone", label: "Everyone" },
              { value: "domain", label: "My domain only" },
              { value: "contacts", label: "My contacts only" },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Response content">
        <div className="py-2 space-y-3">
          <div>
            <label
              htmlFor="autoreply-subject"
              className="block text-xs font-medium mb-1"
            >
              Subject
            </label>
            <input
              id="autoreply-subject"
              type="text"
              value={subject}
              onChange={(e) =>
                onServerChange({ autoReplySubject: e.target.value })
              }
              placeholder="Out of office"
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full min-h-[44px] sm:min-h-[36px] rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="autoreply-body"
              className="block text-xs font-medium mb-1"
            >
              Message
            </label>
            <textarea
              id="autoreply-body"
              rows={5}
              value={body}
              onChange={(e) =>
                onServerChange({ autoReplyBody: e.target.value })
              }
              placeholder="Thank you for your email. I am away and will respond when I return."
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full rounded-lg border p-3 text-sm"
            />
          </div>
        </div>
      </SettingCard>
    </div>
  );
}
