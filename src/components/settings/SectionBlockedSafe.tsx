"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { removeTrustedImageSender } from "@/lib/mail/trusted-images";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
} from "./SettingsUi";

interface SenderEntry {
  id: string;
  list_type: "blocked" | "safe";
  entry: string;
  created_at: string;
}

export function SectionBlockedSafe({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const [blocked, setBlocked] = useState<SenderEntry[]>([]);
  const [safe, setSafe] = useState<SenderEntry[]>([]);
  const [blockedInput, setBlockedInput] = useState("");
  const [safeInput, setSafeInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/sender-lists")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setBlocked(d.blocked || []);
        setSafe(d.safe || []);
      });
    return () => {
      active = false;
    };
  }, []);

  async function addEntry(listType: "blocked" | "safe", value: string) {
    setErrorMsg(null);
    const res = await fetch("/api/settings/sender-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listType, entry: value }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Could not add entry");
      return;
    }
    setBlocked(data.blocked || []);
    setSafe(data.safe || []);
    if (listType === "blocked") setBlockedInput("");
    else setSafeInput("");
  }

  async function removeEntry(id: string) {
    const res = await fetch(
      `/api/settings/sender-lists?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      const data = await res.json();
      setBlocked(data.blocked || []);
      setSafe(data.safe || []);
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Blocked & safe senders"
        description="Control which addresses or domains bypass spam filtering or are automatically sent to Spam."
      />

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg px-4 py-2.5 text-xs font-medium border bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200"
        >
          {errorMsg}
        </div>
      )}

      <SettingCard
        title="Spam filtering sensitivity"
        description="Choose how aggressively suspicious incoming mail is routed to Spam."
      >
        <SettingRow
          label="Filter level"
          description="Strict lowers the spam score threshold for unauthenticated senders."
        >
          <SegmentedControl
            ariaLabel="Spam filtering sensitivity"
            value={prefs.spamSensitivity}
            onChange={(val) => onChange({ spamSensitivity: val })}
            options={[
              { value: "standard", label: "Standard" },
              { value: "strict", label: "Strict" },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Blocked senders and domains"
        description="Messages from these email addresses or domains are delivered directly to Spam."
      >
        <div className="py-2 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addEntry("blocked", blockedInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              required
              value={blockedInput}
              onChange={(e) => setBlockedInput(e.target.value)}
              placeholder="spammer@example.com or spamdomain.com"
              aria-label="Add blocked sender or domain"
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex-1 min-h-[44px] sm:min-h-[36px] rounded-lg border px-3 py-1.5 text-sm font-mono"
            />
            <button
              type="submit"
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 rounded-lg px-3.5 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Block
            </button>
          </form>

          {blocked.length === 0 ? (
            <p className="text-xs text-[#4B5563] dark:text-[#B4BDC8]">
              No blocked senders or domains.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--env-card-border)]">
              {blocked.map((item) => (
                <li
                  key={item.id}
                  className="py-2 flex items-center justify-between gap-3"
                >
                  <span className="text-xs font-mono truncate">{item.entry}</span>
                  <button
                    type="button"
                    onClick={() => removeEntry(item.id)}
                    aria-label={`Unblock ${item.entry}`}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingCard>

      <SettingCard
        title="Safe senders and domains"
        description="Messages from these senders are never marked as Spam."
      >
        <div className="py-2 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addEntry("safe", safeInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              required
              value={safeInput}
              onChange={(e) => setSafeInput(e.target.value)}
              placeholder="trusted@partner.com or partner.com"
              aria-label="Add safe sender or domain"
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex-1 min-h-[44px] sm:min-h-[36px] rounded-lg border px-3 py-1.5 text-sm font-mono"
            />
            <button
              type="submit"
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 rounded-lg px-3.5 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Trust
            </button>
          </form>

          {safe.length === 0 ? (
            <p className="text-xs text-[#4B5563] dark:text-[#B4BDC8]">
              No safe senders or domains added yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--env-card-border)]">
              {safe.map((item) => (
                <li
                  key={item.id}
                  className="py-2 flex items-center justify-between gap-3"
                >
                  <span className="text-xs font-mono truncate">{item.entry}</span>
                  <button
                    type="button"
                    onClick={() => removeEntry(item.id)}
                    aria-label={`Remove ${item.entry} from safe senders`}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingCard>

      <SettingCard
        title="Senders whose images always show"
        description="Images from these senders load without asking, as long as the message is verified as really coming from them. Add a sender with Always show from this sender on one of their emails."
      >
        {prefs.imageTrustedSenders.length === 0 ? (
          <p className="py-3 text-xs text-[var(--env-muted)]">No senders added yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--env-card-border)]">
            {prefs.imageTrustedSenders.map((sender) => (
              <li key={sender} className="py-2 flex items-center justify-between gap-3">
                <span className="text-xs font-mono truncate">{sender}</span>
                <button
                  type="button"
                  onClick={() => onChange({ imageTrustedSenders: removeTrustedImageSender(prefs.imageTrustedSenders, sender) })}
                  aria-label={`Stop always showing images from ${sender}`}
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SettingCard>
    </div>
  );
}
