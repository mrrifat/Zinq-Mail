"use client";

import { useEffect, useState } from "react";
import type { UserPreferences } from "@/lib/settings/preferences";
import type { TrackerReport } from "@/lib/mail/tracker-stats";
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
        title="Privacy"
        description="Many emails carry hidden trackers that tell the sender when you opened them, where you were and what you clicked. Zinq removes them."
      />

      <SettingCard
        title="Privacy report"
        description={
          report
            ? `What Zinq blocked in emails you received in ${monthName(report.month)}.`
            : "What Zinq blocked in emails you received this month."
        }
      >
        {failed ? (
          <p className="py-3 text-[13px] text-[var(--env-muted)]">The report could not be loaded. Try again later.</p>
        ) : !report ? (
          <p className="py-3 text-[13px] text-[var(--env-muted)]">Loading…</p>
        ) : (
          <div className="py-3 space-y-4">
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <div>
                <div className="text-[28px] font-semibold leading-none text-[var(--env-text)]">
                  {report.blocked.toLocaleString()}
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--env-muted)]">
                  trackers blocked in {report.trackedEmails.toLocaleString()}{" "}
                  {report.trackedEmails === 1 ? "email" : "emails"}
                </div>
              </div>
              <div>
                <div className="text-[28px] font-semibold leading-none text-[var(--env-text)]">
                  {report.pixels.toLocaleString()}
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--env-muted)]">hidden &quot;read&quot; pixels removed</div>
              </div>
              <div>
                <div className="text-[28px] font-semibold leading-none text-[var(--env-text)]">
                  {report.links.toLocaleString()}
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--env-muted)]">tracked links cleaned or flagged</div>
              </div>
            </div>

            {topCompanies.length > 0 ? (
              <div>
                <div className="mb-2 text-[13px] font-medium text-[var(--env-text)]">Who tried to track you</div>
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
              <p className="text-[13px] text-[var(--env-muted)]">No trackers found in your mail this month yet.</p>
            )}

            <p className="text-[12.5px] text-[var(--env-muted)]">
              {monthName(report.previousMonth.month)}: {report.previousMonth.blocked.toLocaleString()} blocked. Since
              you started counting: {report.allTime.toLocaleString()}.
            </p>
          </div>
        )}
      </SettingCard>

      <SettingCard title="Protection">
        <SettingRow
          label="Block email trackers"
          htmlFor="privacy-block-trackers"
          description="Removes hidden read pixels and cleans tracked links. Links that can't be cleaned ask before they open."
        >
          <ToggleSwitch
            id="privacy-block-trackers"
            label="Block email trackers"
            checked={prefs.blockEmailTrackers}
            onChange={(v) => onChange({ blockEmailTrackers: v })}
          />
        </SettingRow>
        <SettingRow
          label="Ask before opening tracked links"
          htmlFor="privacy-warn-tracked-links"
          description="Some links can't be cleaned because they go through the sender's click tracker. Zinq warns you first, so you can choose not to open them."
        >
          <ToggleSwitch
            id="privacy-warn-tracked-links"
            label="Ask before opening tracked links"
            checked={prefs.warnTrackedLinks}
            onChange={(v) => onChange({ warnTrackedLinks: v })}
          />
        </SettingRow>
        <SettingRow
          label="Load images automatically"
          htmlFor="privacy-load-images"
          description="Images load through Zinq's private image server, so senders never see your IP address or device. Turn off to be asked first. Images in Spam always wait for you."
        >
          <ToggleSwitch
            id="privacy-load-images"
            label="Load images automatically"
            checked={prefs.proxyExternalImages}
            onChange={(v) => onChange({ proxyExternalImages: v })}
          />
        </SettingRow>
        <SettingRow
          label="Monthly privacy email"
          htmlFor="privacy-report-email"
          description="A short summary early each month of the trackers Zinq blocked for you."
        >
          <ToggleSwitch
            id="privacy-report-email"
            label="Monthly privacy email"
            checked={prefs.privacyReportEmail}
            onChange={(v) => onChange({ privacyReportEmail: v })}
          />
        </SettingRow>
        <SettingRow
          label="Mail apps"
          description="Mail you read in apps like Apple Mail, Outlook or Thunderbird has its trackers removed too."
        >
          <span className="text-[13px] text-[var(--env-muted)]">Always on</span>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
