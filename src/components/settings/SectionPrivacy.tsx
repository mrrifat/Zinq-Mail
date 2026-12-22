"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { UserPreferences } from "@/lib/settings/preferences";
import type { TrackerReport } from "@/lib/mail/tracker-stats";
import { offlineMailEnabled, setOfflineMailEnabled } from "@/lib/offline/offline-mail";
import { SectionHeader, SettingCard, SettingRow, ToggleSwitch } from "./SettingsUi";

function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: "long", timeZone: "UTC" });
}

export function SectionPrivacy({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const t = useTranslations("settings");
  // Kept per device, not per account: a shared computer can be off while your phone is on.
  const [offlineMail, setOfflineMail] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOfflineMail(offlineMailEnabled());
  }, []);
  const [report, setReport] = useState<TrackerReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/privacy-report")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => {
        if (active) setReport(d.report || null);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const topCompanies = report?.companies.slice(0, 8) || [];
  const maxCount = topCompanies[0]?.count || 1;

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t("privacy")}
        description={t("manyEmailsCarryHiddenTrackers")}
      />

      <SettingCard
        title={t("privacyReport")}
        description={
          report
            ? t("whatZinqBlockedInEmails2", { monthName: monthName(report.month) })
            : t("whatZinqBlockedInEmails")
        }
      >
        {failed ? (
          <p className="py-3 text-[13px] text-[var(--env-muted)]">{t("theReportCouldNotBe")}</p>
        ) : !report ? (
          <p className="py-3 text-[13px] text-[var(--env-muted)]">{t("loading")}</p>
        ) : (
          <div className="py-3 space-y-4">
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <div>
                <div className="text-[28px] font-semibold leading-none text-[var(--env-text)]">
                  {report.blocked.toLocaleString()}
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--env-muted)]">{t("trackersBlockedIn")}{" "}{report.trackedEmails.toLocaleString()}{" "}
                  {report.trackedEmails === 1 ? t("email") : t("emails")}
                </div>
              </div>
              <div>
                <div className="text-[28px] font-semibold leading-none text-[var(--env-text)]">
                  {report.pixels.toLocaleString()}
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--env-muted)]">{t("hiddenReadPixelsRemoved")}</div>
              </div>
              <div>
                <div className="text-[28px] font-semibold leading-none text-[var(--env-text)]">
                  {report.links.toLocaleString()}
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--env-muted)]">{t("trackedLinksCleanedOrFlagged")}</div>
              </div>
            </div>

            {topCompanies.length > 0 ? (
              <div>
                <div className="mb-2 text-[13px] font-medium text-[var(--env-text)]">{t("whoTriedToTrackYou")}</div>
                <ul className="space-y-1.5">
                  {topCompanies.map((c) => (
                    <li key={c.company} className="flex items-center gap-3 text-[13px]">
                      <span className="w-40 shrink-0 truncate text-[var(--env-text)]">{c.company}</span>
                      <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
                        <span
                          className="absolute inset-y-0 left-0 rounded-full bg-[var(--env-accent)]"
                          style={{ width: `${Math.max(4, Math.round((c.count / maxCount) * 100))}%` }}
                        />
                      </span>
                      <span className="w-10 shrink-0 text-right tabular-nums text-[var(--env-muted)]">{c.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-[13px] text-[var(--env-muted)]">{t("noTrackersFoundInYour")}</p>
            )}

            <p className="text-[12.5px] text-[var(--env-muted)]">{t("monthnameTolocalestringBlockedSinceYou", { monthName: monthName(report.previousMonth.month), toLocaleString: report.previousMonth.blocked.toLocaleString(), toLocaleString2: report.allTime.toLocaleString() })}</p>
          </div>
        )}
      </SettingCard>

      <SettingCard title={t("protection")}>
        <SettingRow
          label={t("blockEmailTrackers")}
          htmlFor="privacy-block-trackers"
          description={t("removesHiddenReadPixelsAnd")}
        >
          <ToggleSwitch
            id="privacy-block-trackers"
            label={t("blockEmailTrackers")}
            checked={prefs.blockEmailTrackers}
            onChange={(v) => onChange({ blockEmailTrackers: v })}
          />
        </SettingRow>
        <SettingRow
          label={t("askBeforeOpeningTrackedLinks")}
          htmlFor="privacy-warn-tracked-links"
          description={t("someLinksCanTBe")}
        >
          <ToggleSwitch
            id="privacy-warn-tracked-links"
            label={t("askBeforeOpeningTrackedLinks")}
            checked={prefs.warnTrackedLinks}
            onChange={(v) => onChange({ warnTrackedLinks: v })}
          />
        </SettingRow>
        <SettingRow
          label={t("loadImagesAutomatically")}
          htmlFor="privacy-load-images"
          description={t("imagesLoadThroughZinqS")}
        >
          <ToggleSwitch
            id="privacy-load-images"
            label={t("loadImagesAutomatically")}
            checked={prefs.proxyExternalImages}
            onChange={(v) => onChange({ proxyExternalImages: v })}
          />
        </SettingRow>
        <SettingRow
          label={t("monthlyPrivacyEmail")}
          htmlFor="privacy-report-email"
          description={t("aShortSummaryEarlyEach")}
        >
          <ToggleSwitch
            id="privacy-report-email"
            label={t("monthlyPrivacyEmail")}
            checked={prefs.privacyReportEmail}
            onChange={(v) => onChange({ privacyReportEmail: v })}
          />
        </SettingRow>
        <SettingRow
          label={t("readMailOffline")}
          description={t("readMailOfflineHelp")}
        >
          <ToggleSwitch
            label={t("readMailOffline")}
            checked={offlineMail}
            onChange={(on) => {
              setOfflineMail(on);
              void setOfflineMailEnabled(on);
            }}
          />
        </SettingRow>
        <SettingRow
          label={t("mailApps")}
          description={t("mailYouReadInApps")}
        >
          <span className="text-[13px] text-[var(--env-muted)]">{t("alwaysOn")}</span>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
