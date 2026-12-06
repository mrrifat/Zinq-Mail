"use client";

import { useState } from "react";
import { CheckCircle2, MailCheck } from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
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
        description="Automatically forward incoming mail to another address after verifying ownership."
      />

      {msg && (
        <div
          role="status"
          className={`rounded-lg px-4 py-2.5 text-xs font-medium border ${
            msg.type === "ok"
              ? "bg-[#EFF8D8] border-[#C6F24E] text-[#1F3A03]"
              : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      <SettingCard
        title="Forwarding destination"
        description="Verification is required before forwarding activates."
      >
        <div className="py-2 space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <input
              type="email"
              value={forwardTo}
              onChange={(e) => onForwardChange(e.target.value)}
              placeholder="forward@example.com"
              aria-label="Forwarding email address"
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex-1 min-w-[220px] min-h-[44px] sm:min-h-[36px] rounded-lg border px-3 py-1.5 text-sm font-mono"
            />
            <button
              type="button"
              disabled={!forwardTo.trim()}
              onClick={sendVerification}
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <MailCheck className="w-3.5 h-3.5" />
              Send verification email
            </button>
          </div>

          {prefs.forwardVerified && forwardTo && (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3F6E0A] dark:text-[#C6F24E]">
              <CheckCircle2 className="w-4 h-4" />
              Verified for {forwardTo}
            </div>
          )}

          {step === "sent" && (
            <form onSubmit={confirmCode} className="flex gap-2 pt-1">
              <input
                type="text"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6-digit code"
                aria-label="Verification code"
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="w-40 min-h-[44px] sm:min-h-[34px] rounded-lg border px-3 text-xs font-mono"
              />
              <button
                type="submit"
                style={{ borderColor: "var(--env-card-border)" }}
                className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-3.5 text-xs font-semibold cursor-pointer"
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
