"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { CheckCircle2, MailCheck } from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  Notice,
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  StatusPill,
  buttonClass,
  fieldClass,
} from "./SettingsUi";
import { sendRequest } from "@/lib/client-request";

export function SectionForwarding({
  forwardTo,
  onForwardChange,
  prefs,
  onPrefsChange,
}: {
  forwardTo: string;
  onForwardChange: (next: string) => void;
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
}) {
  const t = useTranslations("settings");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"idle" | "sent">("idle");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  async function sendVerification() {
    setMsg(null);
    const res = await sendRequest("/api/settings/forwarding/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forwardTo }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || t("failedToSendVerification") });
      return;
    }
    setStep("sent");
    onPrefsChange({ forwardVerified: false });
    setMsg({
      type: "ok",
      text: data.devHint
        ? t("verificationCodeSentToSentto", { sentTo: data.sentTo, devHint: data.devHint })
        : t("verificationCodeSentToSentto2", { sentTo: data.sentTo }),
    });
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await sendRequest("/api/settings/forwarding/verify", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forwardTo, code }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || t("invalidVerificationCode") });
      return;
    }
    setStep("idle");
    setCode("");
    onPrefsChange({ forwardVerified: true });
    setMsg({ type: "ok", text: t("forwardingAddressVerifiedAndActive") });
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("forwarding")}
        description={t("sendACopyOfIncoming")}
      />

      {msg && (
        <Notice tone={msg.type}>{msg.text}</Notice>
      )}

      <SettingCard
        title={t("forwardingDestination")}
        description={t("verificationIsRequiredBeforeForwarding")}
      >
        <div className="py-2 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <input
              type="email"
              value={forwardTo}
              onChange={(e) => onForwardChange(e.target.value)}
              placeholder="forward@example.com"
              aria-label={t("forwardingEmailAddress")}
              autoComplete="email"
              className={`${fieldClass} flex-1 min-w-0`}
            />
            <button
              type="button"
              disabled={!forwardTo.trim()}
              onClick={sendVerification}
              className={buttonClass("secondary")}
            >
              <MailCheck strokeWidth={1.75} />{t("sendVerificationEmail")}</button>
          </div>

          {prefs.forwardVerified && forwardTo && (
            <StatusPill tone="ok">
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} />{t("verifiedForForwardto", { forwardTo: forwardTo })}</StatusPill>
          )}

          {step === "sent" && (
            <form onSubmit={confirmCode} className="flex flex-wrap gap-2 pt-1">
              <input
                type="text"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={t("n6DigitCode")}
                aria-label={t("verificationCode")}
                inputMode="numeric"
                autoComplete="one-time-code"
                className={`${fieldClass} w-40 tabular-nums tracking-widest`}
              />
              <button
                type="submit"
                className={buttonClass("primary")}
              >{t("verifyCode")}</button>
            </form>
          )}
        </div>

        <SettingRow
          label={t("afterForwardingAMessage")}
          description={t("chooseWhatHappensToThe")}
        >
          <SegmentedControl
            ariaLabel="Action after forwarding"
            value={prefs.forwardMode}
            onChange={(val) => onPrefsChange({ forwardMode: val })}
            options={[
              { value: "keep", label: t("keepInInbox") },
              { value: "archive", label: t("moveToArchive") },
              { value: "delete", label: t("delete") },
            ]}
          />
        </SettingRow>
      </SettingCard>
    </div>
  );
}
