"use client";

import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
  fieldClass,
  fieldLabelClass,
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
        description="Reply automatically while you're away. Each sender gets your reply at most once every 4 days."
      />

      <SettingCard
        title="Vacation responder"
        description="Turn replies on, and choose dates and who gets them if you like."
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
            className={`${fieldClass} w-full sm:w-44`}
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
            className={`${fieldClass} w-full sm:w-44`}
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
        <div className="py-2 space-y-4">
          <div>
            <label htmlFor="autoreply-subject" className={fieldLabelClass}>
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
              className={`${fieldClass} w-full`}
            />
          </div>
          <div>
            <label htmlFor="autoreply-body" className={fieldLabelClass}>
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
              className={`${fieldClass} w-full py-2.5 leading-relaxed resize-y`}
            />
          </div>
        </div>
      </SettingCard>
    </div>
  );
}
