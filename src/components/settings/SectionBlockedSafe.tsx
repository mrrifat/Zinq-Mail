"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { removeTrustedImageSender } from "@/lib/mail/trusted-images";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  Notice,
  SectionHeader,
  buttonClass,
  fieldClass,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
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
        <Notice tone="err">{errorMsg}</Notice>
      )}

      <SettingCard
        title="Screener"
        description="Mail from people writing to you for the first time waits in Screener until you let them in or block them."
      >
        <SettingRow
          label="Screen first-time senders"
          description="Contacts, people you've written to and senders you already get mail from skip the Screener. Mail apps still show screened mail in the inbox."
          htmlFor="toggle-screener"
        >
          <ToggleSwitch
            id="toggle-screener"
            label="Screen first-time senders"
            checked={prefs.screenerEnabled}
            onChange={(val) => onChange({ screenerEnabled: val })}
          />
        </SettingRow>
      </SettingCard>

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
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              required
              value={blockedInput}
              onChange={(e) => setBlockedInput(e.target.value)}
              placeholder="spammer@example.com or spamdomain.com"
              aria-label="Add blocked sender or domain"
              autoComplete="off"
              spellCheck={false}
              className={`${fieldClass} flex-1 min-w-0`}
            />
            <button
              type="submit"
              className={buttonClass("secondary")}
            >
              <Plus strokeWidth={1.75} />
              Block
            </button>
          </form>

          {blocked.length === 0 ? (
            <p className="text-[13px] text-[var(--env-muted)]">
              No blocked senders or domains.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
              {blocked.map((item) => (
                <li
                  key={item.id}
                  className="py-1.5 flex items-center justify-between gap-3"
                >
                  <span className="text-sm truncate">{item.entry}</span>
                  <button
                    type="button"
                    onClick={() => removeEntry(item.id)}
                    aria-label={`Unblock ${item.entry}`}
                    title={`Unblock ${item.entry}`}
                    className="p-2 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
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
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              required
              value={safeInput}
              onChange={(e) => setSafeInput(e.target.value)}
              placeholder="trusted@partner.com or partner.com"
              aria-label="Add safe sender or domain"
              autoComplete="off"
              spellCheck={false}
              className={`${fieldClass} flex-1 min-w-0`}
            />
            <button
              type="submit"
              className={buttonClass("secondary")}
            >
              <Plus strokeWidth={1.75} />
              Trust
            </button>
          </form>

          {safe.length === 0 ? (
            <p className="text-[13px] text-[var(--env-muted)]">
              No safe senders or domains added yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
              {safe.map((item) => (
                <li
                  key={item.id}
                  className="py-1.5 flex items-center justify-between gap-3"
                >
                  <span className="text-sm truncate">{item.entry}</span>
                  <button
                    type="button"
                    onClick={() => removeEntry(item.id)}
                    aria-label={`Remove ${item.entry} from safe senders`}
                    title={`Remove ${item.entry} from safe senders`}
                    className="p-2 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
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
          <p className="py-3 text-[13px] text-[var(--env-muted)]">No senders added yet.</p>
        ) : (
          <ul className="py-1 divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
            {prefs.imageTrustedSenders.map((sender) => (
              <li key={sender} className="py-1.5 flex items-center justify-between gap-3">
                <span className="text-sm truncate">{sender}</span>
                <button
                  type="button"
                  onClick={() => onChange({ imageTrustedSenders: removeTrustedImageSender(prefs.imageTrustedSenders, sender) })}
                  aria-label={`Stop always showing images from ${sender}`}
                  title={`Stop always showing images from ${sender}`}
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SettingCard>
    </div>
  );
}
