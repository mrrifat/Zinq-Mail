"use client";

import { LOCALES, type Locale } from "@/i18n/locales";
import { useEffect, useState } from "react";
import { Check, Copy, ImagePlus } from "lucide-react";
import { AVATAR_COLORS, getAvatarColor, getInitials } from "@/lib/avatar";
import type { UserPreferences } from "@/lib/settings/preferences";
import Link from "next/link";
import { ReferCard } from "@/components/ReferCard";
import { ZinqSelect } from "@/components/ZinqSelect";
import { DeleteAccountCard } from "./DeleteAccountCard";
import { DelegationCard } from "./DelegationCard";
import {
  ActionButton,
  Notice,
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  StatusPill,
  buttonClass,
  fieldClass,
} from "./SettingsUi";

const AVATAR_COLOR_NAMES = ["Slate", "Graphite", "Sage", "Steel blue", "Bronze", "Plum"];
const MAX_PHOTO_BYTES = 300 * 1024;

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
  const avatarBg = getAvatarColor(avatarColor, user.email);
  const initials = getInitials(displayName || user.name, user.email);

  const [photoUrl, setPhotoUrl] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/settings/avatar")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.avatarDataUrl === "string") setPhotoUrl(d.avatarDataUrl);
      })
      .catch(() => {});
  }, []);

  async function savePhoto(next: string) {
    setPhotoBusy(true);
    setPhotoError("");
    try {
      const res = await fetch("/api/settings/avatar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarDataUrl: next }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPhotoError(d.error || "Could not save the photo. Please try another image.");
        return;
      }
      setPhotoUrl(d.avatarDataUrl || "");
      window.dispatchEvent(new CustomEvent("zinq:avatar-changed", { detail: d.avatarDataUrl || "" }));
    } catch {
      setPhotoError("Could not save the photo. Check your connection and try again.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function onPhotoChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError("That image is larger than 300 KB. Please pick a smaller one.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") void savePhoto(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function copyEmail() {
    void navigator.clipboard.writeText(user.email).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Account"
        description="Your profile and how Zinq Mail talks to you."
      />

      <div
        style={{ backgroundColor: "var(--sl-muted, var(--env-row-hover))" }}
        className="flex flex-wrap items-center gap-4 rounded-2xl p-4 sm:p-5"
      >
        {photoUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={photoUrl}
            alt=""
            className="size-16 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            style={{ backgroundColor: avatarBg }}
            className="flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-semibold text-white transition-colors duration-200"
            aria-hidden="true"
          >
            {initials}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-[var(--env-text)]">
            {displayName || user.name}
          </p>
          <p className="truncate text-sm text-[var(--env-muted)]">{user.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <label className={buttonClass("secondary", "sm", photoBusy ? "opacity-60 pointer-events-none" : "")}>
            <ImagePlus strokeWidth={1.75} />
            {photoBusy ? "Saving..." : photoUrl ? "Change photo" : "Add photo"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={onPhotoChosen}
              className="sr-only"
            />
          </label>
          {photoUrl && (
            <ActionButton
              size="sm"
              variant="ghost"
              disabled={photoBusy}
              onClick={() => void savePhoto("")}
            >
              Remove
            </ActionButton>
          )}
        </div>
      </div>
      {photoError && <Notice tone="err">{photoError}</Notice>}

      <SettingCard
        title="Profile"
        description="How your name and initials appear across Zinq Mail and to the people you write to."
      >
        <SettingRow label="Primary address" description="Your sign-in address. It can't be changed.">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate text-sm text-[var(--env-text)]">
              {user.email}
            </span>
            <ActionButton
              size="sm"
              variant="ghost"
              onClick={copyEmail}
              aria-label="Copy email address"
              title="Copy email address"
            >
              {copied ? <Check strokeWidth={2} /> : <Copy strokeWidth={1.75} />}
              {copied ? "Copied" : "Copy"}
            </ActionButton>
          </div>
        </SettingRow>

        <SettingRow label="Display name" htmlFor="account-display-name">
          <input
            id="account-display-name"
            type="text"
            value={displayName}
            onChange={(e) => onProfileChange({ name: e.target.value })}
            autoComplete="name"
            className={`${fieldClass} w-full sm:w-64`}
          />
        </SettingRow>

        <SettingRow
          label="Initials colour"
          description={photoUrl ? "Shown wherever your photo can't be." : "The colour behind your initials."}
        >
          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Initials colour">
            {AVATAR_COLORS.map((c, i) => {
              const selected = avatarBg.toLowerCase() === c.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onProfileChange({ avatarColor: c })}
                  style={{ backgroundColor: c }}
                  aria-label={AVATAR_COLOR_NAMES[i] ?? c}
                  title={AVATAR_COLOR_NAMES[i] ?? c}
                  className={`flex size-8 sm:size-7 items-center justify-center rounded-full cursor-pointer transition-[box-shadow,transform] duration-150 focus-visible:outline-none ring-offset-2 ring-offset-[var(--env-card-bg)] focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] ${
                    selected ? "ring-2 ring-[var(--env-text)]" : "hover:scale-105"
                  }`}
                >
                  {selected && <Check className="size-3.5 text-white" strokeWidth={2.25} />}
                </button>
              );
            })}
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
          description="Language used for menus and buttons. Mail you receive is not changed."
          htmlFor="account-language"
        >
          <ZinqSelect
            id="account-language"
            size="xs"
            align="right"
            className="min-w-[180px]"
            value={prefs.language}
            onChange={(v) => onPrefsChange({ language: v as Locale })}
            options={LOCALES.map((l) => ({
              value: l.code,
              label: l.code === "en" ? l.label : `${l.label} (${l.name})`,
            }))}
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
            <StatusPill>{planLabel || `Zinq ${edition}`}</StatusPill>
            {individualTier === "free" && (
              <Link
                href="/settings?tab=addresses"
                className={buttonClass("primary", "sm")}
              >
                Upgrade
              </Link>
            )}
          </div>
        </SettingRow>
        {individualTier === "free" && (
          <div className="py-3 text-[13px] text-[var(--env-muted)]">
            Need more space? Personal is $2/month for 10 GB, with no footer and extra addresses.
          </div>
        )}
        <div className="py-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span className="font-medium">
              {isAdmin ? "Storage shared by your organisation" : "Mailbox storage"}
            </span>
            <span className="tabular-nums text-[var(--env-muted)]">
              {formatBytes(used)} of {formatBytes(quota)} ({pct}%)
            </span>
          </div>
          <div
            className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label="Storage used"
          >
            <div
              style={{
                width: `${pct}%`,
                backgroundColor: pct >= 90 ? "#DC2626" : pct >= 75 ? "#D97706" : "var(--env-accent)",
              }}
              className="h-full rounded-full transition-[width] duration-500"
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
