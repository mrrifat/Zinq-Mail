"use client";

import { Columns2, Rows3, PanelBottom } from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

export function SectionMailLayout({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Mail layout"
        description="How your message list looks and what happens when you open or remove mail."
      />

      <SettingCard
        title="Message list"
        description="Where messages open and how much fits on screen."
      >
        <SettingRow
          label="Reading pane"
          description="Show the open message beside the list, below it, or full width."
        >
          <SegmentedControl
            ariaLabel="Reading pane position"
            value={prefs.readingPane}
            onChange={(val) => onChange({ readingPane: val })}
            options={[
              {
                value: "right",
                label: "Right",
                icon: <Columns2 className="w-3.5 h-3.5" />,
              },
              {
                value: "bottom",
                label: "Bottom",
                icon: <PanelBottom className="w-3.5 h-3.5" />,
              },
              {
                value: "off",
                label: "Off",
                icon: <Rows3 className="w-3.5 h-3.5" />,
              },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Density"
          description="Compact fits more on screen: smaller rows, menus and headers, and no pictures in the message list."
        >
          <SegmentedControl
            ariaLabel="Density"
            value={prefs.density}
            onChange={(val) => onChange({ density: val })}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Message preview lines"
          description="Lines of message text shown under each subject."
        >
          <SegmentedControl
            ariaLabel="Message preview lines"
            value={prefs.previewLines}
            onChange={(val) => onChange({ previewLines: val })}
            options={[
              { value: 0, label: "None" },
              { value: 1, label: "1 line" },
              { value: 2, label: "2 lines" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Show sender avatars"
          description="Show a photo or initials next to each message."
          htmlFor="toggle-avatars"
        >
          <ToggleSwitch
            id="toggle-avatars"
            label="Show sender avatars"
            checked={prefs.showAvatars}
            onChange={(val) => onChange({ showAvatars: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Reading"
        description="Grouping, read status, and where you land after removing a message."
      >
        <SettingRow
          label="Conversation view"
          description="Group replies to the same email into one conversation."
          htmlFor="toggle-conversation"
        >
          <ToggleSwitch
            id="toggle-conversation"
            label="Conversation view"
            checked={prefs.conversationView}
            onChange={(val) => onChange({ conversationView: val })}
          />
        </SettingRow>

        <SettingRow
          label="Mark as read"
          description="When an opened message stops counting as unread."
        >
          <SegmentedControl
            ariaLabel="Mark as read timing"
            value={prefs.markAsRead}
            onChange={(val) => onChange({ markAsRead: val })}
            options={[
              { value: "immediate", label: "Immediately" },
              { value: "3s", label: "After 3s" },
              { value: "never", label: "Manually" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="After deleting or archiving"
          description="What opens after you archive or delete the open message."
        >
          <SegmentedControl
            ariaLabel="After delete or archive"
            value={prefs.afterDeleteArchive}
            onChange={(val) => onChange({ afterDeleteArchive: val })}
            options={[
              { value: "next", label: "Next message" },
              { value: "previous", label: "Previous message" },
              { value: "list", label: "Back to list" },
            ]}
          />
        </SettingRow>
      </SettingCard>
    </div>
  );
}
