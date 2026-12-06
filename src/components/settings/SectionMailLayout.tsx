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
        description="Control how your message list, reading pane, and conversations behave."
      />

      <SettingCard
        title="Reading pane & list density"
        description="Choose where messages open and how compact rows appear."
      >
        <SettingRow
          label="Reading pane"
          description="Show message content to the right, below, or open full width."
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
                label: "Off (List)",
                icon: <Rows3 className="w-3.5 h-3.5" />,
              },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Message list density"
          description="Adjust row padding and spacing across folders."
        >
          <SegmentedControl
            ariaLabel="Message list density"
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
          description="Number of snippet lines shown below each subject."
        >
          <SegmentedControl
            ariaLabel="Message preview lines"
            value={prefs.previewLines}
            onChange={(val) => onChange({ previewLines: val })}
            options={[
              { value: 0, label: "0 lines" },
              { value: 1, label: "1 line" },
              { value: 2, label: "2 lines" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Show sender avatars"
          description="Display initials or profile badges next to each message."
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
        title="Reading & conversation behavior"
        description="Customize threading, read status timing, and navigation after triage."
      >
        <SettingRow
          label="Conversation view"
          description="Group related replies into a single expandable thread."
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
          description="When a selected message should automatically be marked read."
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
          description="Where focus moves after you remove the open message."
        >
          <SegmentedControl
            ariaLabel="After delete or archive"
            value={prefs.afterDeleteArchive}
            onChange={(val) => onChange({ afterDeleteArchive: val })}
            options={[
              { value: "next", label: "Next item" },
              { value: "previous", label: "Previous item" },
              { value: "list", label: "Return to list" },
            ]}
          />
        </SettingRow>
      </SettingCard>
    </div>
  );
}
