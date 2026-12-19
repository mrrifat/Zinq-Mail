"use client";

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
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"idle" | "sent">("idle");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  async function sendVerification() {
    setMsg(null);
    const res = await fetch("/api/settings/forwarding/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forwardTo }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Failed to send verification" });
      return;
    }
    setStep("sent");
    onPrefsChange({ forwardVerified: false });
    setMsg({
      type: "ok",
      text: data.devHint
        ? `Verification code sent to ${data.sentTo} (dev code: ${data.devHint})`
        : `Verification code sent to ${data.sentTo}`,
    });
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/settings/forwarding/verify", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forwardTo, code }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Invalid verification code" });
      return;
    }
    setStep("idle");
    setCode("");
    onPrefsChange({ forwardVerified: true });
    setMsg({ type: "ok", text: "Forwarding address verified and active." });
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Forwarding"
        description="Send a copy of incoming mail to another address. We email that address a code first, to check it's yours."
      />

      {msg && (
        <Notice tone={msg.type}>{msg.text}</Notice>
      )}

      <SettingCard
        title="Forwarding destination"
        description="Verification is required before forwarding activates."
      >
        <div className="py-2 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <input
              type="email"
              value={forwardTo}
              onChange={(e) => onForwardChange(e.target.value)}
              placeholder="forward@example.com"
              aria-label="Forwarding email address"
              autoComplete="email"
              className={`${fieldClass} flex-1 min-w-0`}
            />
            <button
              type="button"
              disabled={!forwardTo.trim()}
              onClick={sendVerification}
              className={buttonClass("secondary")}
            >
              <MailCheck strokeWidth={1.75} />
              Send verification email
            </button>
          </div>

          {prefs.forwardVerified && forwardTo && (
            <StatusPill tone="ok">
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} />
              Verified for {forwardTo}
            </StatusPill>
          )}

          {step === "sent" && (
            <form onSubmit={confirmCode} className="flex flex-wrap gap-2 pt-1">
              <input
                type="text"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6-digit code"
                aria-label="Verification code"
                inputMode="numeric"
                autoComplete="one-time-code"
                className={`${fieldClass} w-40 tabular-nums tracking-widest`}
              />
              <button
                type="submit"
                className={buttonClass("primary")}
              >
                Verify code
              </button>
            </form>
          )}
        </div>

        <SettingRow
          label="After forwarding a message"
          description="Choose what happens to the original copy in your mailbox."
        >
          <SegmentedControl
            ariaLabel="Action after forwarding"
            value={prefs.forwardMode}
            onChange={(val) => onPrefsChange({ forwardMode: val })}
            options={[
              { value: "keep", label: "Keep in Inbox" },
              { value: "archive", label: "Move to Archive" },
              { value: "delete", label: "Delete" },
            ]}
          />
        </SettingRow>
      </SettingCard>
    </div>
  );
}
