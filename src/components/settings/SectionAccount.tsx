"use client";

import type { UserPreferences } from "@/lib/settings/preferences";
import { ReferCard } from "@/components/ReferCard";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
} from "./SettingsUi";

const AVATAR_COLORS = [
  "#11151B",
  "#4F46E5",
  "#0D9488",
  "#EA580C",
  "#DB2777",
  "#7C3AED",
  "#0284C7",
  "#B4481C",
];

const TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dhaka",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SectionAccount({
  user,
  edition,
  orgStorage,
  displayName,
  avatarColor,
  onProfileChange,
  prefs,
  onPrefsChange,
}: {
  user: {
    email: string;
    name: string;
    role: string;
    storage_used_bytes: number;
    storage_quota_bytes: number;
  };
  edition: string;
  orgStorage: { usedBytes: number; quotaBytes: number };
  displayName: string;
  avatarColor: string;
  onProfileChange: (patch: { name?: string; avatarColor?: string }) => void;
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
}) {
  const isAdmin = user.role === "owner" || user.role === "admin";
  const used = isAdmin ? orgStorage.usedBytes : user.storage_used_bytes;
  const quota = isAdmin ? orgStorage.quotaBytes : user.storage_quota_bytes;
  const pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Account"
        description="Manage your profile identity, regional formatting, and storage quota."
      />

      <SettingCard
        title="Identity & avatar"
        description="How your name and avatar appear across Zinq Mail and to recipients."
      >
        <SettingRow label="Primary address" description="Read-only mailbox identifier.">
          <span className="font-mono text-xs px-2.5 py-1.5 rounded-md bg-black/5 dark:bg-white/5">
            {user.email}
          </span>
        </SettingRow>

        <SettingRow label="Display name" htmlFor="account-display-name">
          <input
            id="account-display-name"
            type="text"
            value={displayName}
            onChange={(e) => onProfileChange({ name: e.target.value })}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="w-64 min-h-[44px] sm:min-h-[36px] rounded-lg border px-3 py-1.5 text-sm"
          />
        </SettingRow>

        <SettingRow
          label="Avatar color"
          description="Pick an accent color for your initials badge."
        >
          <div className="flex flex-wrap items-center gap-2">
            {AVATAR_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onProfileChange({ avatarColor: c })}
                style={{ backgroundColor: c }}
                aria-label={`Select avatar color ${c}`}
                className={`h-7 w-7 rounded-full border-2 cursor-pointer transition-transform ${
                  avatarColor === c
                    ? "border-[var(--env-accent)] scale-110"
                    : "border-transparent"
                }`}
              />
            ))}
          </div>
        </SettingRow>

        <SettingRow
          label="Profile photo"
          description="Custom avatar image upload."
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled
              style={{ borderColor: "var(--env-card-border)" }}
              className="min-h-[34px] px-3 py-1.5 rounded-lg border text-xs font-medium opacity-50 cursor-not-allowed"
            >
              Upload photo
            </button>
            <span className="rounded-full bg-black/5 dark:bg-white/10 px-2 py-0.5 text-[10px] font-semibold">
              Coming soon
            </span>
          </div>
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Regional & time format"
        description="Controls timestamps in the message list and headers."
      >
        <SettingRow label="Time zone" htmlFor="account-timezone">
          <select
            id="account-timezone"
            value={prefs.timezone}
            onChange={(e) => onPrefsChange({ timezone: e.target.value })}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 py-1.5 text-xs font-medium"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </SettingRow>

        <SettingRow
          label="Language"
          description="Interface localization (i18n-ready)."
          htmlFor="account-language"
        >
          <select
            id="account-language"
            value={prefs.language}
            onChange={(e) =>
              onPrefsChange({ language: e.target.value as "en" | "zh" | "ar" })
            }
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="en">English (US)</option>
            <option value="zh">简体中文 (Chinese)</option>
            <option value="ar">العربية (Arabic · RTL)</option>
          </select>
        </SettingRow>

        <SettingRow label="Date format">
          <SegmentedControl
            ariaLabel="Date format"
            value={prefs.dateFormat}
            onChange={(val) => onPrefsChange({ dateFormat: val })}
            options={[
              { value: "YYYY-MM-DD", label: "YYYY-MM-DD" },
              { value: "MM/DD/YYYY", label: "MM/DD/YYYY" },
              { value: "DD/MM/YYYY", label: "DD/MM/YYYY" },
            ]}
          />
        </SettingRow>

        <SettingRow label="Time format">
          <SegmentedControl
            ariaLabel="Time format"
            value={prefs.timeFormat}
            onChange={(val) => onPrefsChange({ timeFormat: val })}
            options={[
              { value: "12h", label: "12-hour" },
              { value: "24h", label: "24-hour" },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Plan & storage"
        description={
          isAdmin
            ? "Organization-wide pooled storage across all mailboxes."
            : "Your personal mailbox storage allocation."
        }
      >
        <SettingRow label="Edition">
          <span className="rounded-full bg-[var(--env-accent-soft)] px-2.5 py-1 text-xs font-semibold capitalize">
            Zinq {edition}
          </span>
        </SettingRow>
        <div className="pt-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">
              {isAdmin ? "Pooled org storage" : "Mailbox storage"}
            </span>
            <span className="font-mono text-[#4B5563] dark:text-[#B4BDC8]">
              {formatBytes(used)} of {formatBytes(quota)} ({pct}%)
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
            <div
              style={{
                width: `${pct}%`,
                backgroundColor: "var(--env-accent)",
              }}
              className="h-full rounded-full transition-all"
            />
          </div>
        </div>
      </SettingCard>

      <ReferCard compact />
    </div>
  );
}
