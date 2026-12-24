"use client";

import { useTranslations } from "next-intl";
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
import { requestFailed, sendRequest } from "@/lib/client-request";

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
  const t = useTranslations("settings");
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
    const res = await sendRequest("/api/settings/sender-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listType, entry: value }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || t("couldNotAddEntry"));
      return;
    }
    setBlocked(data.blocked || []);
    setSafe(data.safe || []);
    if (listType === "blocked") setBlockedInput("");
    else setSafeInput("");
  }

  async function removeEntry(id: string) {
    const res = await sendRequest(
      `/api/settings/sender-lists?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
    if (res.ok) {
      const data = await res.json();
      setBlocked(data.blocked || []);
      setSafe(data.safe || []);
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("blockedSafeSenders")}
        description={t("controlWhichAddressesOrDomains")}
      />

      {errorMsg && (
        <Notice tone="err">{errorMsg}</Notice>
      )}

      <SettingCard
        title={t("screener")}
        description={t("mailFromPeopleWritingTo")}
      >
        <SettingRow
          label={t("screenFirstTimeSenders")}
          description={t("contactsPeopleYouVeWritten")}
          htmlFor="toggle-screener"
        >
          <ToggleSwitch
            id="toggle-screener"
            label={t("screenFirstTimeSenders")}
            checked={prefs.screenerEnabled}
            onChange={(val) => onChange({ screenerEnabled: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title={t("spamFilteringSensitivity")}
        description={t("chooseHowAggressivelySuspiciousIncoming")}
      >
        <SettingRow
          label={t("filterLevel")}
          description={t("strictLowersTheSpamScore")}
        >
          <SegmentedControl
            ariaLabel="Spam filtering sensitivity"
            value={prefs.spamSensitivity}
            onChange={(val) => onChange({ spamSensitivity: val })}
            options={[
              { value: "standard", label: t("standard") },
              { value: "strict", label: t("strict") },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title={t("blockedSendersAndDomains")}
        description={t("messagesFromTheseEmailAddresses")}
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
              placeholder={t("spammerExampleComOrSpamdomain")}
              aria-label={t("addBlockedSenderOrDomain")}
              autoComplete="off"
              spellCheck={false}
              className={`${fieldClass} flex-1 min-w-0`}
            />
            <button
              type="submit"
              className={buttonClass("secondary")}
            >
              <Plus strokeWidth={1.75} />{t("block")}</button>
          </form>

          {blocked.length === 0 ? (
            <p className="text-[13px] text-[var(--env-muted)]">{t("noBlockedSendersOrDomains")}</p>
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
                    aria-label={t("unblockEntry", { entry: item.entry })}
                    title={t("unblockEntry", { entry: item.entry })}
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
        title={t("safeSendersAndDomains")}
        description={t("messagesFromTheseSendersAre")}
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
              placeholder={t("trustedPartnerComOrPartner")}
              aria-label={t("addSafeSenderOrDomain")}
              autoComplete="off"
              spellCheck={false}
              className={`${fieldClass} flex-1 min-w-0`}
            />
            <button
              type="submit"
              className={buttonClass("secondary")}
            >
              <Plus strokeWidth={1.75} />{t("trust")}</button>
          </form>

          {safe.length === 0 ? (
            <p className="text-[13px] text-[var(--env-muted)]">{t("noSafeSendersOrDomains")}</p>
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
                    aria-label={t("removeEntryFromSafeSenders", { entry: item.entry })}
                    title={t("removeEntryFromSafeSenders", { entry: item.entry })}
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
        title={t("sendersWhoseImagesAlwaysShow")}
        description={t("imagesFromTheseSendersLoad")}
      >
        {prefs.imageTrustedSenders.length === 0 ? (
          <p className="py-3 text-[13px] text-[var(--env-muted)]">{t("noSendersAddedYet")}</p>
        ) : (
          <ul className="py-1 divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
            {prefs.imageTrustedSenders.map((sender) => (
              <li key={sender} className="py-1.5 flex items-center justify-between gap-3">
                <span className="text-sm truncate">{sender}</span>
                <button
                  type="button"
                  onClick={() => onChange({ imageTrustedSenders: removeTrustedImageSender(prefs.imageTrustedSenders, sender) })}
                  aria-label={t("stopAlwaysShowingImagesFrom", { sender })}
                  title={t("stopAlwaysShowingImagesFrom", { sender })}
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
