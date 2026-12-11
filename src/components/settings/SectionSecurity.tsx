"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Laptop, Lock, Trash2 } from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import { ActionButton, SectionHeader, SettingCard, SettingRow, ToggleSwitch } from "./SettingsUi";
import { SecurityExtras } from "./SecurityExtras";
import { RecoveryEmailCard } from "./RecoveryEmailCard";
import { TotpQr } from "./TotpQr";
import { PasswordInputWithGenerator } from "@/components/PasswordInputWithGenerator";

interface SessionItem {
  id: string;
  user_agent: string;
  ip: string;
  created_at: string;
  last_seen_at: string;
  isCurrent: boolean;
}

interface AppPasswordItem {
  id: string;
  label: string;
  last_used_at: string | null;
  created_at: string;
}

function formatSessionTime(value: string | null | undefined): string {
  if (!value) return "unknown";
  const d = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function SectionSecurity({
  initialTotpEnabled,
  prefs,
  onPrefsChange,
}: {
  initialTotpEnabled: boolean;
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
}) {
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  // Password change
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [pwSaving, setPwSaving] = useState(false);

  // 2FA
  const [totpEnabled, setTotpEnabled] = useState(initialTotpEnabled);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpUri, setTotpUri] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [disablePw, setDisablePw] = useState("");
  const [recoveryRemaining, setRecoveryRemaining] = useState<number | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [regenPw, setRegenPw] = useState("");
  const [regenOpen, setRegenOpen] = useState(false);

  // Recovery phrase (12-word)
  const [phraseConfigured, setPhraseConfigured] = useState(false);
  const [phrasePw, setPhrasePw] = useState("");
  const [generatedPhrase, setGeneratedPhrase] = useState<string | null>(null);
  const [phraseSaving, setPhraseSaving] = useState(false);

  // Sessions & App passwords
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [appPasswords, setAppPasswords] = useState<AppPasswordItem[]>([]);
  const [newAppLabel, setNewAppLabel] = useState("");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/sessions").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/app-passwords").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/2fa/recovery").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/recovery-phrase").then((r) => (r.ok ? r.json() : null)),
    ]).then(([s, a, rec, rp]) => {
      if (!active) return;
      if (s?.sessions) setSessions(s.sessions);
      if (a?.appPasswords) setAppPasswords(a.appPasswords);
      if (typeof rec?.remaining === "number") setRecoveryRemaining(rec.remaining);
      if (typeof rp?.configured === "boolean") setPhraseConfigured(rp.configured);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (newPassword !== confirmPassword) {
      setMsg({ type: "err", text: "New passwords do not match" });
      return;
    }
    setPwSaving(true);
    try {
      const res = await fetch("/api/settings/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, revokeOthers }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: data.error || "Password update failed" });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMsg({ type: "ok", text: "Password updated successfully." });
    } finally {
      setPwSaving(false);
    }
  }

  async function start2fa() {
    const res = await fetch("/api/settings/2fa", { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setTotpSecret(data.secret);
      setTotpUri(data.uri || "");
    }
  }

  async function confirm2fa(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings/2fa", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: totpCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Invalid verification code" });
      return;
    }
    setTotpEnabled(true);
    setTotpSecret(null);
    setTotpCode("");
    if (Array.isArray(data.recoveryCodes)) {
      setRecoveryCodes(data.recoveryCodes);
      setRecoveryRemaining(data.recoveryCodes.length);
    }
    setMsg({ type: "ok", text: "Two-factor authentication enabled. Save your backup recovery codes below." });
  }

  async function regenerateRecoveryCodes(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings/2fa/recovery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: regenPw }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Could not regenerate backup codes" });
      return;
    }
    setRegenPw("");
    setRegenOpen(false);
    setRecoveryCodes(data.codes || []);
    setRecoveryRemaining(data.remaining ?? 0);
    setMsg({ type: "ok", text: "New backup recovery codes generated. Previous codes are invalidated." });
  }

  function downloadRecoveryCodes(codes: string[]) {
    const blob = new Blob(
      [
        "Zinq Mail 2FA Backup Recovery Codes\n" +
          "Keep these in a safe place. Each code can be used once.\n\n" +
          codes.join("\n") +
          "\n",
      ],
      { type: "text/plain;charset=utf-8" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "zinq-mail-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function disable2fa(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings/2fa", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: disablePw }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Could not disable 2FA" });
      return;
    }
    setTotpEnabled(false);
    setDisablePw("");
    setRecoveryCodes(null);
    setRecoveryRemaining(0);
    setMsg({ type: "ok", text: "Two-factor authentication disabled." });
  }

  async function signOutOtherSessions() {
    const res = await fetch("/api/sessions", { method: "DELETE" });
    if (res.ok) {
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      setMsg({ type: "ok", text: "Signed out all other active sessions." });
    }
  }

  async function createAppPassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings/app-passwords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: newAppLabel || "Mail App" }),
    });
    const data = await res.json();
    if (res.ok) {
      setCreatedSecret(data.password);
      setNewAppLabel("");
      setAppPasswords((prev) => [
        {
          id: data.id,
          label: data.label,
          last_used_at: null,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
  }

  async function deleteAppPassword(id: string) {
    const res = await fetch(
      `/api/settings/app-passwords?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setAppPasswords((prev) => prev.filter((a) => a.id !== id));
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Security"
        description="Manage your password, two-factor authentication, app passwords, recovery email, and active sessions."
      />

      {msg && (
        <div
          role="status"
          className={`rounded-lg px-4 py-2.5 text-xs font-medium border ${
            msg.type === "ok"
              ? "bg-[#EFF8D8] border-[#E8693A] text-[#1F3A03]"
              : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      <SettingCard
        title="Change password"
        description="Use a strong, unique password. You can generate one automatically."
      >
        <form onSubmit={handleChangePassword} className="py-2 space-y-3.5 max-w-md">
          <div>
            <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
              Current password
            </label>
            <PasswordInputWithGenerator
              value={currentPassword}
              onChange={setCurrentPassword}
              minLength={1}
              placeholder="Enter current password"
              ariaLabel="Current password"
              showStrength={false}
              allowGenerate={false}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
              New password
            </label>
            <PasswordInputWithGenerator
              value={newPassword}
              onChange={setNewPassword}
              onGenerated={(pw) => setConfirmPassword(pw)}
              minLength={8}
              placeholder="Min 8 characters"
              ariaLabel="New password"
              showStrength
              allowGenerate
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
              Confirm new password
            </label>
            <PasswordInputWithGenerator
              value={confirmPassword}
              onChange={setConfirmPassword}
              minLength={8}
              placeholder="Re-enter new password"
              ariaLabel="Confirm new password"
              showStrength={false}
              allowGenerate={false}
            />
            {confirmPassword.length > 0 && newPassword !== confirmPassword && (
              <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                Passwords do not match.
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={revokeOthers}
              onChange={(e) => setRevokeOthers(e.target.checked)}
              className="accent-[var(--env-accent)] rounded"
            />
            Sign out all other devices
          </label>
          <button
            type="submit"
            disabled={pwSaving || (confirmPassword.length > 0 && newPassword !== confirmPassword)}
            className="min-h-[44px] sm:min-h-[36px] rounded-xl btn-zinq-primary px-4 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {pwSaving ? "Updating..." : "Update password"}
          </button>
        </form>
      </SettingCard>

      <SettingCard
        title="Two-step sign-in"
        description="Require an authenticator code when signing in."
      >
        <SettingRow
          label="Status"
          description={
            totpEnabled
              ? "Two-factor authentication is active."
              : "Not enabled yet."
          }
        >
          {totpEnabled ? (
            <form onSubmit={disable2fa} className="flex gap-2">
              <input
                type="password"
                required
                value={disablePw}
                onChange={(e) => setDisablePw(e.target.value)}
                placeholder="Confirm password"
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="min-h-[36px] rounded-lg border px-2.5 text-xs w-36"
              />
              <button
                type="submit"
                className="min-h-[36px] rounded-lg border border-red-200 px-3 text-xs font-medium text-red-700 dark:border-red-800 dark:text-red-300 cursor-pointer"
              >
                Disable 2FA
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={start2fa}
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3.5 text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Enable 2FA
            </button>
          )}
        </SettingRow>

        {totpSecret && (
          <form onSubmit={confirm2fa} className="pt-3 space-y-2.5">
            <div className="text-xs">
              Scan this QR code with your authenticator app (Google Authenticator, Microsoft Authenticator,
              1Password...). Can&apos;t scan? Type in the key below instead.
            </div>
            {totpUri && <TotpQr uri={totpUri} />}
            <code className="block rounded-lg bg-black/5 dark:bg-white/10 px-3 py-2 text-xs font-mono">
              {totpSecret}
            </code>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="6-digit code"
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="min-h-[36px] rounded-lg border px-3 text-xs font-mono w-36"
              />
              <button
                type="submit"
                style={{
                  backgroundColor: "var(--env-accent)",
                  color: "var(--env-on-accent)",
                }}
                className="min-h-[36px] rounded-lg px-3.5 text-xs font-semibold cursor-pointer"
              >
                Verify & activate
              </button>
            </div>
          </form>
        )}

        {totpEnabled && (
          <div className="pt-3 border-t space-y-2.5" style={{ borderColor: "var(--env-card-border)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-medium">Backup recovery codes:</span>{" "}
                <span className="opacity-80">
                  {recoveryRemaining === null
                    ? "Loading..."
                    : `${recoveryRemaining} unused code${recoveryRemaining === 1 ? "" : "s"} remaining`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRegenOpen((v) => !v)}
                style={{ borderColor: "var(--env-card-border)" }}
                className="min-h-[32px] rounded-lg border px-3 text-xs font-medium cursor-pointer"
              >
                {regenOpen ? "Cancel" : "Regenerate codes"}
              </button>
            </div>

            {regenOpen && (
              <form onSubmit={regenerateRecoveryCodes} className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  required
                  value={regenPw}
                  onChange={(e) => setRegenPw(e.target.value)}
                  placeholder="Confirm password"
                  style={{
                    backgroundColor: "var(--env-canvas-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="min-h-[34px] rounded-lg border px-2.5 text-xs w-44"
                />
                <button
                  type="submit"
                  style={{
                    backgroundColor: "var(--env-card-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="min-h-[34px] rounded-lg border hover:bg-[var(--env-row-hover)] px-3 text-xs font-medium cursor-pointer"
                >
                  Generate 10 new codes
                </button>
              </form>
            )}

            {recoveryCodes && recoveryCodes.length > 0 && (
              <div className="rounded-lg border border-[#E8693A] bg-[#EFF8D8] p-3 space-y-2 text-[#11151B]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    Save these single-use backup codes (shown once):
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(recoveryCodes.join("\n"));
                        setMsg({ type: "ok", text: "Backup codes copied to clipboard." });
                      }}
                      className="rounded border border-[#11151B]/25 bg-white px-2.5 py-1 text-xs font-medium cursor-pointer"
                    >
                      Copy all
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadRecoveryCodes(recoveryCodes)}
                      className="rounded border border-[#11151B]/25 bg-white px-2.5 py-1 text-xs font-medium cursor-pointer"
                    >
                      Download .txt
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 font-mono text-xs">
                  {recoveryCodes.map((c) => (
                    <code key={c} className="rounded bg-white/80 px-2 py-1 text-center">
                      {c}
                    </code>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </SettingCard>

      <RecoveryEmailCard />

      <SettingCard
        title="12-word recovery phrase"
        description="Reset your password offline if you ever forget it, even without a recovery email."
      >
        <div className="py-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[var(--env-muted)]">
              {phraseConfigured
                ? "A 12-word recovery phrase is active on your account."
                : "No recovery phrase generated yet."}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setMsg(null);
                setPhraseSaving(true);
                try {
                  const res = await fetch("/api/settings/recovery-phrase", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ currentPassword: phrasePw }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setMsg({ type: "err", text: data.error || "Could not generate recovery phrase" });
                    return;
                  }
                  setPhrasePw("");
                  setPhraseConfigured(true);
                  setGeneratedPhrase(data.phrase);
                  setMsg({ type: "ok", text: "Save this 12-word recovery phrase somewhere safe." });
                } finally {
                  setPhraseSaving(false);
                }
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="password"
                required
                value={phrasePw}
                onChange={(e) => setPhrasePw(e.target.value)}
                placeholder="Confirm password"
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="h-9 rounded-xl border px-3 text-xs w-40"
              />
              <button
                type="submit"
                disabled={phraseSaving}
                style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
                className="h-9 px-3.5 rounded-lg border text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50"
              >
                {phraseSaving
                  ? "Generating..."
                  : phraseConfigured
                    ? "Regenerate phrase"
                    : "Generate 12-word phrase"}
              </button>
            </form>
          </div>

          {generatedPhrase && (
            <div className="rounded-xl border border-[#E8693A] bg-[#FDF1EB] dark:bg-[#E8693A]/10 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  Save this 12-word recovery phrase now (shown once):
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(generatedPhrase);
                      setMsg({ type: "ok", text: "Recovery phrase copied." });
                    }}
                    className="rounded-lg border border-black/15 bg-white dark:bg-zinc-900 px-2.5 py-1 text-xs font-medium cursor-pointer"
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob(
                        [
                          `Zinq Mail 12-Word Account Recovery Phrase\n\n${generatedPhrase}\n\nKeep this phrase offline and private. Anyone with it can reset your password.\n`,
                        ],
                        { type: "text/plain" }
                      );
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "zinq-recovery-phrase.txt";
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="rounded-lg border border-black/15 bg-white dark:bg-zinc-900 px-2.5 py-1 text-xs font-medium cursor-pointer"
                  >
                    Download .txt
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 font-mono text-xs">
                {generatedPhrase.split(" ").map((word, idx) => (
                  <div
                    key={`${idx}-${word}`}
                    className="rounded-lg bg-white/85 dark:bg-black/30 px-2 py-1 text-center"
                  >
                    <span className="opacity-50 mr-1">{idx + 1}.</span>
                    {word}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </SettingCard>

      <SecurityExtras prefs={prefs} onPrefsChange={onPrefsChange} onMessage={setMsg} />

      <SettingCard
        title="App passwords"
        description="Generate dedicated passwords for IMAP/SMTP mail clients."
      >
        <div className="py-2 space-y-3">
          {createdSecret && (
            <div className="rounded-lg border border-[#E8693A] bg-[#EFF8D8] p-3 flex items-center justify-between gap-2 text-[#11151B]">
              <div>
                <div className="text-xs font-semibold">
                  Copy this password now (shown once):
                </div>
                <code className="text-xs font-mono">{createdSecret}</code>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(createdSecret);
                  setCopiedSecret(true);
                  setTimeout(() => setCopiedSecret(false), 1500);
                }}
                className="px-2.5 py-1 rounded bg-white text-xs font-medium border inline-flex items-center gap-1"
              >
                {copiedSecret ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedSecret ? "Copied" : "Copy"}
              </button>
            </div>
          )}

          <form onSubmit={createAppPassword} className="flex gap-2">
            <input
              type="text"
              value={newAppLabel}
              onChange={(e) => setNewAppLabel(e.target.value)}
              placeholder="e.g. Apple Mail on iPhone"
              aria-label="App password label"
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex-1 min-h-[44px] sm:min-h-[34px] rounded-lg border px-3 text-xs"
            />
            <button
              type="submit"
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="min-h-[44px] sm:min-h-[34px] rounded-lg border hover:bg-[var(--env-row-hover)] px-3.5 text-xs font-medium cursor-pointer"
            >
              Generate
            </button>
          </form>

          {appPasswords.map((ap) => (
            <div
              key={ap.id}
              className="py-2 flex items-center justify-between border-t border-[var(--env-card-border)]"
            >
              <div>
                <div className="text-xs font-medium">{ap.label}</div>
                <div className="text-[11px] font-mono text-[#4B5563] dark:text-[#B4BDC8]">
                  Created {ap.created_at}
                </div>
              </div>
              <button
                type="button"
                onClick={() => deleteAppPassword(ap.id)}
                aria-label={`Revoke ${ap.label}`}
                className="p-1.5 text-red-600 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </SettingCard>

      <SettingCard
        title="Active sessions & recent login activity"
        description="Review devices signed in to your mailbox."
      >
        <div className="py-2 space-y-2">
          {sessions.some((s) => !s.isCurrent) && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={signOutOtherSessions}
                className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
              >
                Sign out all other devices
              </button>
            </div>
          )}
          {(showAllSessions ? sessions : sessions.slice(0, 5)).map((s) => (
            <div
              key={s.id}
              className="py-2.5 flex items-center gap-3 border-t border-[var(--env-card-border)]"
            >
              <Laptop className="w-4 h-4 shrink-0 text-[#4B5563] dark:text-[#B4BDC8]" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium truncate">
                  {s.user_agent || "Web browser"}{" "}
                  {s.isCurrent && (
                    <span className="ml-1.5 rounded-full bg-[var(--env-accent-soft)] px-2 py-0.5 text-[10px] font-semibold">
                      Current
                    </span>
                  )}
                </div>
                <div className="text-[12px] text-[var(--env-muted)] tabular-nums truncate">
                  IP {s.ip || "unknown"} · Signed in {formatSessionTime(s.created_at)} · Last seen{" "}
                  {formatSessionTime(s.last_seen_at)}
                </div>
              </div>
            </div>
          ))}
          {sessions.length > 5 && (
            <button
              type="button"
              onClick={() => setShowAllSessions((v) => !v)}
              className="mt-1 text-[13px] font-medium text-[var(--env-muted)] hover:text-current cursor-pointer"
            >
              {showAllSessions ? "Show fewer" : `Show all ${sessions.length} sessions`}
            </button>
          )}
        </div>
      </SettingCard>

      <PgpWkdCard />
    </div>
  );
}

function Fingerprint({ value }: { value: string }) {
  return (
    <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[12.5px] text-[#11151B] dark:text-[#EEF1EA]">
      {value.split(" ").map((g, i) => (
        <span key={i}>{g}</span>
      ))}
    </div>
  );
}

function PgpWkdCard() {
  const [state, setState] = useState<{
    on: boolean;
    ownKey: boolean;
    email: string;
    fingerprint: string;
    autoEncrypt: boolean;
    autocrypt: boolean;
    publicKey: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [showExport, setShowExport] = useState(false);
  const [password, setPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirmOff, setConfirmOff] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [armored, setArmored] = useState("");

  async function importKey(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setBusy(true);
    const r = await fetch("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "import", publicKeyArmored: armored }),
    });
    setBusy(false);
    if (!r.ok) {
      setMsg((await r.json().catch(() => ({}))).error || "Could not save the key.");
      return;
    }
    setArmored("");
    setShowImport(false);
    await load();
  }

  async function load() {
    const r = await fetch("/api/pgp").catch(() => null);
    if (r?.ok) setState(await r.json());
  }

  useEffect(() => {
    let alive = true;
    fetch("/api/pgp")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d) setState(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  function download(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/pgp-keys" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function turnOn() {
    setBusy(true);
    setMsg("");
    const r = await fetch("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "on" }),
    });
    setBusy(false);
    if (!r.ok) {
      setMsg((await r.json().catch(() => ({}))).error || "Could not turn on PGP.");
      return;
    }
    await load();
  }

  async function turnOff() {
    setBusy(true);
    await fetch("/api/pgp", { method: "DELETE" });
    setBusy(false);
    setConfirmOff(false);
    await load();
  }

  async function saveSetting(patch: { autoEncrypt?: boolean; autocrypt?: boolean }) {
    setState((s) => (s ? { ...s, ...patch } : s));
    await fetch("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "settings", ...patch }),
    });
  }

  async function exportKey(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setBusy(true);
    const r = await fetch("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "export", password, passphrase }),
    });
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setMsg(d.error || "Could not download the key.");
      return;
    }
    download(`${state?.email || "zinq"}-private-key.asc`, d.privateKey);
    setPassword("");
    setPassphrase("");
    setShowExport(false);
  }

  const fp = (state?.fingerprint || "").replace(/(.{4})/g, "$1 ").trim();
  const inputCls =
    "w-full h-9 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3 text-[13px] text-[#11151B] dark:text-[#EEF1EA] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]";

  return (
    <SettingCard
      title="PGP encryption"
      description="Send and receive encrypted mail with anyone who uses PGP, such as Proton, Thunderbird or Mailvelope users. Zinq makes and looks after the keys for you."
    >
      {!state ? (
        <div className="py-4 text-[13px] text-[var(--env-muted)]">Loading...</div>
      ) : state.ownKey ? (
        <>
          <SettingRow label="Your own public key is published" description={`Key for ${state.email}. You hold the private key, so read encrypted mail in your own PGP app.`}>
            <ActionButton variant="danger" size="sm" onClick={() => void turnOff()} disabled={busy}>
              Remove key
            </ActionButton>
          </SettingRow>
          <div className="py-4">
            <div className="text-[13px] text-[var(--env-muted)]">Fingerprint</div>
            <Fingerprint value={fp} />
          </div>
        </>
      ) : !state.on ? (
        <>
          <SettingRow
            label="Turn on PGP for this address"
            description="Creates your key and publishes it, so other people's mail apps can encrypt mail to you."
          >
            <ActionButton onClick={() => void turnOn()} disabled={busy}>
              <Lock className="w-3.5 h-3.5" aria-hidden />
              {busy ? "Creating key..." : "Turn on PGP"}
            </ActionButton>
          </SettingRow>
          <div className="py-4">
            {!showImport ? (
              <button
                type="button"
                onClick={() => setShowImport(true)}
                className="text-left text-[13px] font-medium text-[var(--env-muted)] hover:text-current underline underline-offset-2 cursor-pointer"
              >
                I already have a PGP key and want to keep the private key myself
              </button>
            ) : (
              <form onSubmit={importKey} className="space-y-3">
                <p className="text-[13px] text-[var(--env-muted)]">
                  Paste your public key. Zinq publishes it so people can encrypt mail to you, and you read that mail in your own PGP app. Zinq can&apos;t open it.
                </p>
                <textarea
                  rows={5}
                  placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----"
                  value={armored}
                  onChange={(e) => setArmored(e.target.value)}
                  className="w-full rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3 py-2 text-[12px] font-mono text-[#11151B] dark:text-[#EEF1EA] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                />
                <div className="flex gap-2">
                  <ActionButton type="submit" disabled={busy || !armored.trim()}>
                    Publish my public key
                  </ActionButton>
                  <ActionButton variant="ghost" onClick={() => setShowImport(false)}>
                    Cancel
                  </ActionButton>
                </div>
              </form>
            )}
          </div>
        </>
      ) : (
        <>
          <SettingRow label="PGP is on" description={`Key for ${state.email}`}>
            <span className="inline-flex items-center gap-1.5 text-[13px] text-emerald-700 dark:text-emerald-400">
              <Check className="w-4 h-4" aria-hidden />
              Active
            </span>
          </SettingRow>
          <div className="py-4">
            <div className="text-[13px] text-[var(--env-muted)]">Fingerprint</div>
            <Fingerprint value={fp} />
          </div>
          <SettingRow
            label="Encrypt automatically"
            description="When every recipient has a PGP key, your message is encrypted and signed before it leaves Zinq."
            htmlFor="toggle-pgp-auto"
          >
            <ToggleSwitch
              id="toggle-pgp-auto"
              label="Encrypt automatically"
              checked={state.autoEncrypt}
              onChange={(v) => void saveSetting({ autoEncrypt: v })}
            />
          </SettingRow>
          <SettingRow
            label="Share my key in every email"
            description="Adds your public key to the message headers (Autocrypt), so people can reply encrypted."
            htmlFor="toggle-pgp-autocrypt"
          >
            <ToggleSwitch
              id="toggle-pgp-autocrypt"
              label="Share my key in every email"
              checked={state.autocrypt}
              onChange={(v) => void saveSetting({ autocrypt: v })}
            />
          </SettingRow>
          <SettingRow
            label="Your keys"
            description="Use the private key to read encrypted mail in a mail app such as Thunderbird."
          >
            <div className="flex flex-wrap gap-2">
              <ActionButton
                size="sm"
                onClick={() => download(`${state.email}-public-key.asc`, state.publicKey)}
              >
                Public key
              </ActionButton>
              <ActionButton size="sm" onClick={() => setShowExport((v) => !v)}>
                Private key
              </ActionButton>
            </div>
          </SettingRow>
          {showExport && (
            <form onSubmit={exportKey} className="py-4 space-y-3 max-w-[420px]">
              <p className="text-[13px] text-[var(--env-muted)]">
                Confirm your password, then choose a passphrase to lock the key file. You will need that passphrase when you add the key to a mail app.
              </p>
              <input
                type="password"
                autoComplete="current-password"
                placeholder="Your Zinq password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Passphrase for the key file (8+ characters)"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className={inputCls}
              />
              <div className="flex gap-2">
                <ActionButton type="submit" disabled={busy || !password || passphrase.length < 8}>
                  Download private key
                </ActionButton>
                <ActionButton variant="ghost" onClick={() => setShowExport(false)}>
                  Cancel
                </ActionButton>
              </div>
            </form>
          )}
          <SettingRow
            label="Turn off PGP"
            description="Deletes your keys. Encrypted mail you receive later can't be opened here."
          >
            {confirmOff ? (
              <div className="flex gap-2">
                <ActionButton variant="danger" size="sm" onClick={() => void turnOff()} disabled={busy}>
                  Delete keys
                </ActionButton>
                <ActionButton variant="ghost" size="sm" onClick={() => setConfirmOff(false)}>
                  Keep
                </ActionButton>
              </div>
            ) : (
              <ActionButton variant="danger" size="sm" onClick={() => setConfirmOff(true)}>
                Turn off
              </ActionButton>
            )}
          </SettingRow>
        </>
      )}
      {msg && <p className="pt-3 text-[13px] text-red-600 dark:text-red-400">{msg}</p>}
      {!state?.ownKey && (
      <p className="pt-4 text-[12.5px] text-[var(--env-muted)] max-w-[560px]">
        Zinq keeps your private key on our servers so webmail, search and mail apps keep working. That protects your mail on its way between providers, but it is not zero-access encryption.
      </p>
      )}
    </SettingCard>
  );
}
