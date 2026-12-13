"use client";

import { AVATAR_COLORS } from "@/lib/avatar";
import type { UserPreferences } from "@/lib/settings/preferences";
import Link from "next/link";
import { ReferCard } from "@/components/ReferCard";
import { ZinqSelect } from "@/components/ZinqSelect";
import { DeleteAccountCard } from "./DeleteAccountCard";
import { DelegationCard } from "./DelegationCard";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
} from "./SettingsUi";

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
  planLabel = "",
  individualTier = null,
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
  planLabel?: string;
  individualTier?: "free" | "personal" | null;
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
        description="Your profile and how Zinq Mail talks to you."
      />

      <div
        style={{ backgroundColor: "var(--sl-muted, var(--env-row-hover))" }}
        className="flex items-center gap-4 rounded-3xl p-4"
      >
        <span className="sl-bg-brand flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-semibold">
          {(displayName || user.name || user.email)
            .split(" ")
            .map((p) => p[0] ?? "")
            .join("")
            .slice(0, 2)
            .toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-[var(--env-text)]">
            {displayName || user.name}
          </p>
          <p className="truncate text-sm text-[var(--env-muted)]">{user.email}</p>
        </div>
        {planLabel && (
          <span
            style={{
              backgroundColor: "var(--env-card-bg)",
              boxShadow: "var(--sl-shadow-soft)",
            }}
            className="hidden sm:inline-flex h-8 items-center rounded-full px-3 text-xs font-medium text-[var(--env-text)]"
          >
            {planLabel}
          </span>
        )}
      </div>

      <SettingCard
        title="Identity & avatar"
        description="How your name and avatar appear across Zinq Mail and to recipients."
      >
        <SettingRow label="Primary address" description="Your sign-in address. It can't be changed.">
          <div className="flex items-center gap-2">
            <span className="text-[14px] text-[#111827] dark:text-[#EEF1EA]">
              {user.email}
            </span>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(user.email)}
              className="h-7 px-2 rounded-md text-xs font-medium text-[var(--env-muted)] hover:text-[#111827] dark:hover:text-[#EEF1EA] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            >
              Copy
            </button>
          </div>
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


      </SettingCard>

      <SettingCard
        title="Regional & time format"
        description="Controls timestamps in the message list and headers."
      >
        <SettingRow label="Time zone" htmlFor="account-timezone">
          <ZinqSelect
            id="account-timezone"
            size="xs"
            align="right"
            className="min-w-[180px]"
            value={prefs.timezone}
            onChange={(v) => onPrefsChange({ timezone: v })}
            options={TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
          />
        </SettingRow>

        <SettingRow
          label="Language"
          description="Language used for menus and buttons."
          htmlFor="account-language"
        >
          <ZinqSelect
            id="account-language"
            size="xs"
            align="right"
            className="min-w-[180px]"
            value={prefs.language}
            onChange={(v) =>
              onPrefsChange({ language: v as "en" | "zh" | "ar" })
            }
            options={[
              { value: "en", label: "English (US)" },
              { value: "zh", label: "简体中文 (Chinese)" },
              { value: "ar", label: "العربية (Arabic · RTL)" },
            ]}
          />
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
            ? "Your organization's plan and the storage shared by all mailboxes."
            : "Your plan and how much space you've used."
        }
      >
        <SettingRow label="Plan">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-[var(--env-accent-soft)] px-2.5 py-1 text-xs font-semibold">
              {planLabel || `Zinq ${edition}`}
            </span>
            {individualTier === "free" && (
              <Link
                href="/settings?tab=addresses"
                style={{ backgroundColor: "var(--env-accent)", color: "var(--env-on-accent)" }}
                className="min-h-[32px] inline-flex items-center rounded-lg px-3 py-1 text-xs font-semibold"
              >
                Upgrade
              </Link>
            )}
          </div>
        </SettingRow>
        {individualTier === "free" && (
          <div className="py-3 text-xs text-[#4B5563] dark:text-[#B4BDC8]">
            Need more space? Personal is $2/month for 10 GB, with no footer and mail apps.
          </div>
        )}
        <div className="pt-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">
              {isAdmin ? "Pooled org storage" : "Mailbox storage"}
            </span>
            <span className="tabular-nums text-[#4B5563] dark:text-[#B4BDC8]">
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

      <DelegationCard />

      <DeleteAccountCard email={user.email} />
    </div>
  );
}
