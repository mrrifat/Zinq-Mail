"use client";

import { useTranslations } from "next-intl";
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
  const t = useTranslations("settings");
  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("mailLayout")}
        description={t("howYourMessageListLooks")}
      />

      <SettingCard
        title={t("messageList")}
        description={t("whereMessagesOpenAndHow")}
      >
        <SettingRow
          label={t("readingPane")}
          description={t("showTheOpenMessageBeside")}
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
          label={t("density")}
          description={t("compactFitsMoreOnScreen")}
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
          label={t("messagePreviewLines")}
          description={t("linesOfMessageTextShown")}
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
          label={t("showSenderAvatars")}
          description={t("showAPhotoOrInitials")}
          htmlFor="toggle-avatars"
        >
          <ToggleSwitch
            id="toggle-avatars"
            label={t("showSenderAvatars")}
            checked={prefs.showAvatars}
            onChange={(val) => onChange({ showAvatars: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title={t("reading")}
        description={t("groupingReadStatusAndWhere")}
      >
        <SettingRow
          label={t("conversationView")}
          description={t("groupRepliesToTheSame")}
          htmlFor="toggle-conversation"
        >
          <ToggleSwitch
            id="toggle-conversation"
            label={t("conversationView")}
            checked={prefs.conversationView}
            onChange={(val) => onChange({ conversationView: val })}
          />
        </SettingRow>

        <SettingRow
          label={t("markAsRead")}
          description={t("whenAnOpenedMessageStops")}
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
          label={t("afterDeletingOrArchiving")}
          description={t("whatOpensAfterYouArchive")}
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
