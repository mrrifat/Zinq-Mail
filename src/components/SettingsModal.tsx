"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Settings,
  Check,
  ShieldCheck,
  Laptop,
  LogOut,
  Mail,
  KeyRound,
  Download,
  Trash2,
  Palette,
  ChevronDown,
  Keyboard,
  User,
} from "lucide-react";
import type { UserProfile } from "@/lib/types";
import { TotpQr } from "@/components/settings/TotpQr";
import { ZINQ_THEMES, type ThemeId } from "@/lib/themes";

export type SettingsTab =
  | "general"
  | "appearance"
  | "security"
  | "apps"
  | "shortcuts";

interface SettingsModalProps {
  user: UserProfile;
  themeId: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  density: "comfortable" | "compact";
  onChangeDensity: (d: "comfortable" | "compact") => void;
  initialTab?: SettingsTab;
  onClose: () => void;
  onSaved: () => void;
}

const COLORS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
];

interface SessionRow {
  id: string;
  user_agent: string;
  ip: string;
  last_seen_at: string;
  isCurrent: boolean;
}

const TABS: Array<{
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "general", label: "General", icon: User },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "apps", label: "Email Apps", icon: Mail },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
];

export function SettingsModal({
  user,
  themeId,
  onSelectTheme,
  density,
  onChangeDensity,
  initialTab = "general",
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [showMoreThemes, setShowMoreThemes] = useState(false);

  const [name, setName] = useState(user.name);
  const [signature, setSignature] = useState(user.signature || "");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [avatarColor, setAvatarColor] = useState(
    user.avatar_color || "#4f46e5"
  );
  const [forwardTo, setForwardTo] = useState(user.forward_to || "");
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(
    Boolean(user.auto_reply_enabled)
  );
  const [autoReplySubject, setAutoReplySubject] = useState(
    user.auto_reply_subject || ""
  );
  const [autoReplyBody, setAutoReplyBody] = useState(
    user.auto_reply_body || ""
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");

  // 2FA state
  useEffect(() => {
    fetch("/api/settings/avatar")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.avatarDataUrl) setAvatarUrl(d.avatarDataUrl);
      })
      .catch(() => {});
  }, []);

  async function saveAvatar(nextUrl: string) {
    setSavingAvatar(true);
    try {
      const res = await fetch("/api/settings/avatar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarDataUrl: nextUrl }),
      });
      if (res.ok) {
        const d = await res.json();
        setAvatarUrl(d.avatarDataUrl || "");
        onSaved();
      }
    } finally {
      setSavingAvatar(false);
    }
  }

  function onAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || file.size > 300 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") void saveAvatar(reader.result);
    };
    reader.readAsDataURL(file);
  }
  const [totpEnabled, setTotpEnabled] = useState(Boolean(user.totp_enabled));
  const [pendingSecret, setPendingSecret] = useState("");
  const [pendingUri, setPendingUri] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [secMsg, setSecMsg] = useState("");

  // Active sessions
  const [sessions, setSessions] = useState<SessionRow[]>([]);

  // App passwords
  const [appPasswords, setAppPasswords] = useState<
    Array<{
      id: string;
      name: string;
      prefix: string;
      last_used_at: string | null;
    }>
  >([]);
  const [newAppPassName, setNewAppPassName] = useState("");
  const [createdAppToken, setCreatedAppToken] = useState("");

  useEffect(() => {
    fetch("/api/sessions")
      .then((r) => r.json())
      .then((d) => setSessions(d.sessions || []))
      .catch(() => {});
    fetch("/api/settings/app-passwords")
      .then((r) => r.json())
      .then((d) => setAppPasswords(d.appPasswords || []))
      .catch(() => {});
  }, []);

  async function createAppPass(e: React.FormEvent) {
    e.preventDefault();
    if (!newAppPassName.trim()) return;
    const res = await fetch("/api/settings/app-passwords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newAppPassName.trim() }),
    });
    const data = await res.json();
    if (res.ok && data.appPassword) {
      setCreatedAppToken(data.appPassword.token);
      setNewAppPassName("");
      setAppPasswords((prev) => [
        {
          id: data.appPassword.id,
          name: data.appPassword.name,
          prefix: data.appPassword.prefix,
          last_used_at: null,
        },
        ...prev,
      ]);
    }
  }

  async function revokeAppPass(id: string) {
    const res = await fetch(
      `/api/settings/app-passwords?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setAppPasswords((prev) => prev.filter((p) => p.id !== id));
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice("");
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          signature,
          avatarColor,
          forwardTo,
          autoReplyEnabled,
          autoReplySubject,
          autoReplyBody,
        }),
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          forwardPending?: boolean;
        };
        setSavedNotice(
          data.forwardPending
            ? "Saved. A new forwarding address must be verified first: open full Settings → Forwarding."
            : "Settings saved"
        );
        onSaved();
      }
    } finally {
      setSaving(false);
    }
  }

  async function start2fa() {
    setSecMsg("");
    const res = await fetch("/api/settings/2fa", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setPendingSecret(data.secret);
      setPendingUri(data.uri || "");
    }
  }

  async function confirm2fa(e: React.FormEvent) {
    e.preventDefault();
    setSecMsg("");
    const res = await fetch("/api/settings/2fa", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: totpCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setSecMsg(data.error || "Invalid code");
      return;
    }
    setTotpEnabled(true);
    setPendingSecret("");
    setTotpCode("");
    setSecMsg("2FA enabled");
    onSaved();
  }

  async function disable2fa(e: React.FormEvent) {
    e.preventDefault();
    setSecMsg("");
    const res = await fetch("/api/settings/2fa", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: disablePassword, code: disableCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setSecMsg(data.error || "Failed to disable 2FA");
      return;
    }
    setTotpEnabled(false);
    setDisablePassword("");
    setDisableCode("");
    setSecMsg("2FA disabled");
    onSaved();
  }

  async function logoutOthers() {
    const res = await fetch("/api/sessions", { method: "DELETE" });
    if (res.ok) {
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      setSecMsg("Signed out other devices");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="w-full max-w-2xl max-h-[88vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="px-6 py-4 border-b flex items-center justify-between shrink-0"
        >
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[var(--env-accent-ink)]" />
            <h2 className="font-[family-name:var(--font-display)] text-base font-semibold tracking-tight">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="px-4 py-2 border-b flex gap-1 overflow-x-auto shrink-0 bg-[var(--env-row-hover)]"
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                  active
                    ? "btn-zinq-primary"
                    : "text-slate-600 dark:text-zinc-400 hover:bg-slate-200/60 dark:hover:bg-zinc-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === "general" && (
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Email Address
                </label>
                <input
                  type="text"
                  disabled
                  value={user.email}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 text-sm text-slate-500 dark:text-zinc-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-2">
                  Profile Photo
                </label>
                <div className="flex items-center gap-3">
                  {avatarUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={avatarUrl}
                      alt={user.name}
                      className="h-10 w-10 rounded-full object-cover border border-slate-200 dark:border-zinc-700"
                    />
                  ) : (
                    <span
                      style={{ backgroundColor: avatarColor }}
                      className="h-10 w-10 rounded-full flex items-center justify-center text-white text-sm font-semibold"
                    >
                      {(name || user.email).slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <label className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-800">
                    {savingAvatar ? "Uploading..." : "Upload photo"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={onAvatarFileChange}
                      className="hidden"
                    />
                  </label>
                  {avatarUrl && (
                    <button
                      type="button"
                      disabled={savingAvatar}
                      onClick={() => void saveAvatar("")}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-2">
                  Avatar Accent Color
                </label>
                <div className="flex gap-2.5">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAvatarColor(c)}
                      style={{ backgroundColor: c }}
                      className={`h-7 w-7 rounded-full flex items-center justify-center transition cursor-pointer ${
                        avatarColor === c
                          ? "ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-110"
                          : "opacity-80 hover:opacity-100"
                      }`}
                    >
                      {avatarColor === c && (
                        <Check className="h-3.5 w-3.5 text-white" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Email Signature
                </label>
                <textarea
                  rows={3}
                  value={signature}
                  onChange={(e) => setSignature(e.target.value)}
                  placeholder="Best regards,&#10;Alex"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm text-slate-900 dark:text-white resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Auto-Forwarding Address (optional)
                </label>
                <input
                  type="email"
                  value={forwardTo}
                  onChange={(e) => setForwardTo(e.target.value)}
                  placeholder="backup@example.com"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm text-slate-900 dark:text-white"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-500">
                  Clear it to stop forwarding. A new address starts forwarding only after you confirm the code we email to it.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 space-y-2.5">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-zinc-200 cursor-pointer">
                  <span>Out-of-Office Auto-Reply</span>
                  <input
                    type="checkbox"
                    checked={autoReplyEnabled}
                    onChange={(e) => setAutoReplyEnabled(e.target.checked)}
                    className="h-4 w-4"
                  />
                </label>
                {autoReplyEnabled && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={autoReplySubject}
                      onChange={(e) => setAutoReplySubject(e.target.value)}
                      placeholder="Out of Office"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    />
                    <textarea
                      rows={2}
                      value={autoReplyBody}
                      onChange={(e) => setAutoReplyBody(e.target.value)}
                      placeholder="I am away and will respond when I return."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs resize-none"
                    />
                  </div>
                )}
              </div>

              {savedNotice && (
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {savedNotice}
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl btn-zinq-primary text-sm font-semibold cursor-pointer"
                >
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          )}

          {tab === "appearance" && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Display Density
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Choose how compact the message list appears.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {(["comfortable", "compact"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeDensity(mode)}
                      className={`px-3.5 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                        density === mode
                          ? "border-[#11151B] dark:border-[var(--env-accent)] bg-slate-50 dark:bg-zinc-800"
                          : "border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                      }`}
                    >
                      <div className="text-xs font-semibold capitalize text-slate-900 dark:text-white">
                        {mode}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {mode === "comfortable"
                          ? "Relaxed spacing between rows"
                          : "Fit more threads on screen"}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Theme
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Choose your preferred light or dark Zinq Mail theme.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMoreThemes(!showMoreThemes)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
                >
                  <span>{showMoreThemes ? "Fewer themes" : "More themes"}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showMoreThemes ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                {ZINQ_THEMES.filter((t) => showMoreThemes || t.featured).map(
                  (theme) => {
                    const active = theme.id === themeId;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => onSelectTheme(theme.id)}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                          active
                            ? "border-[#11151B] dark:border-[var(--env-accent)] bg-slate-50 dark:bg-zinc-800"
                            : "border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="flex -space-x-1 shrink-0">
                            {theme.swatches.map((hex, i) => (
                              <span
                                key={i}
                                style={{ backgroundColor: hex }}
                                className="h-4 w-4 rounded-full border border-white dark:border-zinc-900"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {theme.name}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {theme.tagline}
                            </div>
                          </div>
                        </div>
                        {active && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: "var(--env-accent)" }}
                          />
                        )}
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          )}

          {tab === "security" && (
            <div className="space-y-6">
              <a
                href="/settings?tab=security"
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-zinc-700 px-4 py-3 text-sm hover:bg-slate-50 dark:hover:bg-zinc-800"
              >
                <span>
                  <span className="block font-bold text-slate-900 dark:text-white">Passkeys, sign-in alerts and security log</span>
                  <span className="block text-xs text-slate-500">Open the full security settings</span>
                </span>
                <span aria-hidden="true" className="text-slate-400">→</span>
              </a>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <ShieldCheck className="h-4 w-4 text-emerald-500" />
                    Two-Factor Authentication (TOTP)
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      totpEnabled
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                        : "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    {totpEnabled ? "Enabled" : "Off"}
                  </span>
                </div>

                {secMsg && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">
                    {secMsg}
                  </p>
                )}

                {!totpEnabled && !pendingSecret && (
                  <button
                    type="button"
                    onClick={start2fa}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-zinc-800 text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Enable Authenticator App (2FA)
                  </button>
                )}

                {pendingSecret && (
                  <form
                    onSubmit={confirm2fa}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2.5"
                  >
                    <p className="text-xs text-slate-600 dark:text-zinc-300">
                      Scan this QR code with Google Authenticator, 1Password or Authy, or type in the key below:
                    </p>
                    {pendingUri && <TotpQr uri={pendingUri} />}
                    <div className="font-mono text-xs p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 select-all break-all">
                      {pendingSecret}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder="Enter 6-digit code"
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Verify &amp; Enable
                      </button>
                    </div>
                  </form>
                )}

                {totpEnabled && (
                  <form onSubmit={disable2fa} className="flex gap-2">
                    <input
                      type="password"
                      required
                      value={disablePassword}
                      onChange={(e) => setDisablePassword(e.target.value)}
                      placeholder="Current password to disable 2FA"
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    />
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value)}
                      placeholder="6-digit code"
                      aria-label="Code from your authenticator app"
                      className="w-28 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
                    >
                      Disable 2FA
                    </button>
                  </form>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <Laptop className="h-4 w-4 text-slate-500" />
                    Active Sessions ({sessions.length})
                  </div>
                  {sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={logoutOthers}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      <LogOut className="h-3 w-3" />
                      Log out other devices
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/70 dark:border-zinc-800 flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                          {s.user_agent || "Browser session"}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {s.ip || "local"} · Last seen {s.last_seen_at}
                        </div>
                      </div>
                      {s.isCurrent && (
                        <span className="px-2 py-0.5 rounded-full btn-zinq-primary text-[10px] font-semibold shrink-0">
                          This device
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "apps" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  IMAP &amp; SMTP Server Settings
                </div>
                <a
                  href="/api/autoconfig/mobileconfig"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Apple .mobileconfig
                </a>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5 text-xs p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/70 dark:border-zinc-800">
                <div>
                  <div className="text-[11px] text-slate-400">
                    IMAP (Incoming)
                  </div>
                  <div className="font-mono text-slate-800 dark:text-zinc-200">
                    Port 993 (SSL) · 143 (STARTTLS)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">
                    SMTP (Outgoing)
                  </div>
                  <div className="font-mono text-slate-800 dark:text-zinc-200">
                    Port 587 (STARTTLS) · 465 (SSL)
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-[11px] text-slate-400">Username: </span>
                  <span className="font-mono text-slate-800 dark:text-zinc-200">
                    {user.email}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                  App Passwords (for Apple Mail, Outlook, Thunderbird)
                </div>
                <form onSubmit={createAppPass} className="flex gap-2">
                  <input
                    type="text"
                    value={newAppPassName}
                    onChange={(e) => setNewAppPassName(e.target.value)}
                    placeholder="e.g. Apple Mail on MacBook"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer"
                  >
                    Generate
                  </button>
                </form>
                {createdAppToken && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs space-y-1">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                      Copy this App Password now (shown once):
                    </div>
                    <div className="font-mono select-all text-emerald-900 dark:text-emerald-100">
                      {createdAppToken}
                    </div>
                  </div>
                )}
                {appPasswords.length > 0 && (
                  <div className="space-y-1.5">
                    {appPasswords.map((ap) => (
                      <div
                        key={ap.id}
                        className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/70 dark:border-zinc-800 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-medium text-slate-800 dark:text-zinc-200">
                            {ap.name}
                          </span>
                          <span className="ml-2 font-mono text-[11px] text-slate-400">
                            {ap.prefix}••••
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => revokeAppPass(ap.id)}
                          className="text-red-500 hover:text-red-600 p-1 cursor-pointer"
                          title="Revoke app password"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "shortcuts" && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Keyboard Shortcuts
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Press any shortcut while outside a text field.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 text-xs rounded-xl border border-slate-200 dark:border-zinc-800 px-4">
                {[
                  ["c", "Compose new email"],
                  ["/", "Focus search bar"],
                  ["r", "Reply to open thread"],
                  ["Esc", "Close modal or open message"],
                  ["?", "Open keyboard shortcuts in Settings"],
                ].map(([key, desc]) => (
                  <div
                    key={key}
                    className="py-2.5 flex items-center justify-between"
                  >
                    <span className="text-slate-700 dark:text-zinc-300">
                      {desc}
                    </span>
                    <kbd className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 font-mono text-[11px] text-slate-700 dark:text-zinc-200">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
