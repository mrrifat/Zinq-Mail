"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { ArrowRight, Download, Upload } from "lucide-react";
import { SectionHeader, SettingCard, SettingRow, buttonClass } from "./SettingsUi";

export function SectionImportExport({ userRole }: { userRole: string }) {
  const t = useTranslations("settings");
  const isAdmin = userRole === "owner" || userRole === "admin";

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("importExport")}
        description={t("bringMailOverFromGmail")}
      />

      <SettingCard
        title={t("importMail")}
        description={t("copyFoldersAndMessagesFrom")}
      >
        <SettingRow
          label={t("fromGmailMicrosoft365Or")}
          description={
            isAdmin
              ? t("runsOnOurServersSo")
              : t("yourOrganisationSAdminRuns")
          }
        >
          {isAdmin ? (
            <Link href="/admin" className={buttonClass("secondary")}>{t("openImportInAdmin")}<ArrowRight strokeWidth={1.75} />
            </Link>
          ) : (
            <span className="text-[13px] text-[var(--env-muted)]">{t("askYourAdmin")}</span>
          )}
        </SettingRow>
        <SettingRow
          label={t("fromAFileMboxOr")}
          description={t("uploadAMailboxYouExported")}
        >
          {isAdmin ? (
            <Link href="/admin" className={buttonClass("secondary")}>
              <Upload strokeWidth={1.75} />{t("uploadInAdmin")}</Link>
          ) : (
            <span className="text-[13px] text-[var(--env-muted)]">{t("askYourAdmin")}</span>
          )}
        </SettingRow>
      </SettingCard>

      <SettingCard
        title={t("exportMail")}
        description={t("downloadEveryMessageYouHaven")}
      >
        <SettingRow
          label={t("downloadMyMailbox")}
          description={t("includesInboxSentDraftsArchive")}
        >
          <a href="/api/settings/export" className={buttonClass("primary")}>
            <Download strokeWidth={1.75} />{t("downloadMbox")}</a>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
