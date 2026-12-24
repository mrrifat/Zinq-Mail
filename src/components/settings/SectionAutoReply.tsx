"use client";

import { useTranslations } from "next-intl";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  Notice,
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
  const t = useTranslations("settings");
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const ended = enabled && prefs.autoReplyEnd !== "" && prefs.autoReplyEnd < today;
  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("automaticReplies")}
        description={t("replyAutomaticallyWhileYouRe")}
      />

      <SettingCard
        title={t("vacationResponder")}
        description={t("turnRepliesOnAndChoose")}
      >
        <SettingRow
          label={t("turnOnAutomaticReplies")}
          description={t("automaticallyRespondToIncomingMail")}
          htmlFor="toggle-autoreply"
        >
          <ToggleSwitch
            id="toggle-autoreply"
            label={t("turnOnAutomaticReplies")}
            checked={enabled}
            onChange={(val) =>
              onServerChange({
                autoReplyEnabled: val,
                // Start from real text: an empty message sends nothing.
                ...(val && !subject.trim() ? { autoReplySubject: t("outOfOffice") } : {}),
                ...(val && !body.trim() ? { autoReplyBody: t("thankYouForYourEmail") } : {}),
              })
            }
          />
        </SettingRow>

        <SettingRow
          label={t("startDateOptional")}
          description={t("leaveBlankToStartImmediately")}
          htmlFor="autoreply-start"
        >
          <input
            id="autoreply-start"
            type="date"
            value={prefs.autoReplyStart}
            onChange={(e) => onPrefsChange({ autoReplyStart: e.target.value, autoReplyTimezone: zone })}
            className={`${fieldClass} w-full sm:w-44`}
          />
        </SettingRow>

        <SettingRow
          label={t("endDateOptional")}
          description={t("leaveBlankUntilManuallyDisabled")}
          htmlFor="autoreply-end"
        >
          <input
            id="autoreply-end"
            type="date"
            min={prefs.autoReplyStart || undefined}
            value={prefs.autoReplyEnd}
            onChange={(e) => onPrefsChange({ autoReplyEnd: e.target.value, autoReplyTimezone: zone })}
            className={`${fieldClass} w-full sm:w-44`}
          />
        </SettingRow>

        {enabled && !body.trim() && <Notice tone="warn">{t("autoReplyEmpty")}</Notice>}
        {ended && <Notice tone="warn">{t("autoReplyEnded")}</Notice>}

        <SettingRow label={t("replyAudience")}>
          <SegmentedControl
            ariaLabel="Automatic reply audience"
            value={prefs.autoReplyAudience}
            onChange={(val) => onPrefsChange({ autoReplyAudience: val })}
            options={[
              { value: "everyone", label: t("everyone") },
              { value: "domain", label: t("myDomainOnly") },
              { value: "contacts", label: t("myContactsOnly") },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard title={t("responseContent")}>
        <div className="py-2 space-y-4">
          <div>
            <label htmlFor="autoreply-subject" className={fieldLabelClass}>{t("subject")}</label>
            <input
              id="autoreply-subject"
              type="text"
              value={subject}
              onChange={(e) =>
                onServerChange({ autoReplySubject: e.target.value })
              }
              placeholder={t("outOfOffice")}
              className={`${fieldClass} w-full`}
            />
          </div>
          <div>
            <label htmlFor="autoreply-body" className={fieldLabelClass}>{t("message")}</label>
            <textarea
              id="autoreply-body"
              rows={5}
              value={body}
              onChange={(e) =>
                onServerChange({ autoReplyBody: e.target.value })
              }
              placeholder={t("thankYouForYourEmail")}
              className={`${fieldClass} w-full py-2.5 leading-relaxed resize-y`}
            />
          </div>
        </div>
      </SettingCard>
    </div>
  );
}
