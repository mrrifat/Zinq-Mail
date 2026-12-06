"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Columns2,
  Copy,
  KeyRound,
  Keyboard,
  Laptop,
  Lock,
  Mail,
  Palette,
  PenLine,
  PlaneTakeoff,
  Rows3,
  Shield,
  Smartphone,
  Trash2,
  User,
} from "lucide-react";
import { ZINQ_THEMES } from "@/lib/themes";

type SettingsTab =
  | "account"
  | "appearance"
  | "signature"
  | "autoreply"
  | "security"
  | "apps"
  | "shortcuts";

interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  signature: string;
  avatar_color: string;
  totp_enabled: number;
  storage_quota_bytes: number;
  storage_used_bytes: number;
  forward_to: string;
  auto_reply_enabled: number;
  auto_reply_subject: string;
  auto_reply_body: string;
}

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

const AVATAR_COLORS = [
  "#11151B",
  "#4F46E5",
  "#0D9488",
  "#EA580C",
  "#DB2777",
  "#7C3AED",
  "#0284C7",
  "#3F6E0A",
];

const SHORTCUTS = [
  { key: "j / ↓", desc: "Next conversation" },
  { key: "k / ↑", desc: "Previous conversation" },
  { key: "c", desc: "Compose new message" },
  { key: "r", desc: "Reply to selected message" },
  { key: "e", desc: "Archive selected message" },
  { key: "#", desc: "Move selected message to Trash" },
  { key: "/", desc: "Focus search bar" },
  { key: "Esc", desc: "Close composer or modal" },
];

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as SettingsTab) || "account";

  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [edition, setEdition] = useState<string>("community");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Account & profile fields
  const [name, setName] = useState("");
  const [avatarColor, setAvatarColor] = useState("#11151B");
  const [signature, setSignature] = useState("");
  const [forwardTo, setForwardTo] = useState("");
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  const [autoReplySubject, setAutoReplySubject] = useState("");
  const [autoReplyBody, setAutoReplyBody] = useState("");
  const [saving, setSaving] = useState(false);

  // Password change
  const [showPwForm, setShowPwForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [pwSaving, setPwSaving] = useState(false);

  // Appearance (synced with localStorage used by WebmailApp)
  const [themeId, setThemeId] = useState<string>(() =>
    typeof window !== "undefined"
      ? localStorage.getItem("zinq_theme_id") || "zinq-light"
      : "zinq-light"
  );
  const [layoutMode, setLayoutMode] = useState<"column" | "row">(() =>
    typeof window !== "undefined" && localStorage.getItem("zinq_layout") === "row"
      ? "row"
      : "column"
  );
  const [density, setDensity] = useState<"comfortable" | "compact">(() =>
    typeof window !== "undefined" && localStorage.getItem("zinq_density") === "compact"
      ? "compact"
      : "comfortable"
  );
  const [conversationView, setConversationView] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? localStorage.getItem("zinq_conversation_view") !== "false"
      : true
  );
  const [shortcutsEnabled, setShortcutsEnabled] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? localStorage.getItem("zinq_shortcuts_enabled") !== "false"
      : true
  );

  // Security: 2FA & Sessions
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpQr, setTotpQr] = useState<string | null>(null);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [sessions, setSessions] = useState<SessionItem[]>([]);

  // Apps & Devices
  const [appPasswords, setAppPasswords] = useState<AppPasswordItem[]>([]);
  const [newAppLabel, setNewAppLabel] = useState("");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/auth/me");
        const data = await res.json();
        if (!active) return;
        if (!data.user) {
          router.replace("/");
          return;
        }
        setUser(data.user);
        setEdition(data.edition || "community");
        setName(data.user.name || "");
        setAvatarColor(data.user.avatar_color || "#11151B");
        setSignature(data.user.signature || "");
        setForwardTo(data.user.forward_to || "");
        setAutoReplyEnabled(Boolean(data.user.auto_reply_enabled));
        setAutoReplySubject(data.user.auto_reply_subject || "");
        setAutoReplyBody(data.user.auto_reply_body || "");
        setTotpEnabled(Boolean(data.user.totp_enabled));
        setLoading(false);

        const [sessRes, appRes] = await Promise.all([
          fetch("/api/sessions"),
          fetch("/api/settings/app-passwords"),
        ]);
        if (sessRes.ok) {
          const s = await sessRes.json();
          if (active) setSessions(s.sessions || []);
        }
        if (appRes.ok) {
          const a = await appRes.json();
          if (active) setAppPasswords(a.appPasswords || []);
        }
      } catch {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [router]);

  function flash(type: "ok" | "err", text: string) {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4000);
  }

  function copyValue(id: string, val: string) {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  async function saveProfileFields(fields: Record<string, unknown>, msg: string) {
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.error || "Could not save settings");
        return;
      }
      setUser(data.user);
      flash("ok", msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      flash("err", "New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      flash("err", "Passwords do not match");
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
        flash("err", data.error || "Password update failed");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowPwForm(false);
      flash("ok", "Password updated");
    } finally {
      setPwSaving(false);
    }
  }

  async function start2fa() {
    const res = await fetch("/api/settings/2fa", { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setTotpQr(data.qrDataUrl || null);
      setTotpSecret(data.secret);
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
      flash("err", data.error || "Invalid verification code");
      return;
    }
    setTotpEnabled(true);
    setTotpQr(null);
    setTotpSecret(null);
    setTotpCode("");
    flash("ok", "Two-factor authentication enabled");
  }

  async function disable2fa(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings/2fa", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: disablePassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      flash("err", data.error || "Failed to disable 2FA");
      return;
    }
    setTotpEnabled(false);
    setDisablePassword("");
    flash("ok", "Two-factor authentication disabled");
  }

  async function logoutOthers() {
    const res = await fetch("/api/sessions", { method: "DELETE" });
    if (res.ok) {
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      flash("ok", "Signed out all other devices");
    }
  }

  async function createAppPassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings/app-passwords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: newAppLabel || "Mail Client" }),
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

  function updateTheme(id: string) {
    setThemeId(id);
    localStorage.setItem("zinq_theme_id", id);
    flash("ok", "Theme updated");
  }

  function updateLayout(mode: "column" | "row") {
    setLayoutMode(mode);
    localStorage.setItem("zinq_layout", mode);
  }

  function updateDensity(mode: "comfortable" | "compact") {
    setDensity(mode);
    localStorage.setItem("zinq_density", mode);
  }

  function toggleConversationView() {
    const next = !conversationView;
    setConversationView(next);
    localStorage.setItem("zinq_conversation_view", String(next));
  }

  function toggleShortcuts() {
    const next = !shortcutsEnabled;
    setShortcutsEnabled(next);
    localStorage.setItem("zinq_shortcuts_enabled", String(next));
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8F4] flex items-center justify-center text-sm text-[#66707D]">
        Loading settings...
      </div>
    );
  }

  if (!user) return null;

  const domain = user.email.split("@")[1] || "example.com";
  const mailHost =
    typeof window !== "undefined" ? window.location.hostname : `mail.${domain}`;

  const navItems: { id: SettingsTab; label: string; icon: typeof User }[] = [
    { id: "account", label: "Account", icon: User },
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "signature", label: "Signature & Forwarding", icon: PenLine },
    { id: "autoreply", label: "Automatic Reply", icon: PlaneTakeoff },
    { id: "security", label: "Security", icon: Shield },
    { id: "apps", label: "Connect Apps & Devices", icon: Smartphone },
    { id: "shortcuts", label: "Keyboard Shortcuts", icon: Keyboard },
  ];

  const initials = (name || user.email)
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B] flex flex-col">
      {/* Top Bar */}
      <header className="h-14 border-b border-[#E4E7DF] bg-white px-4 md:px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7DF] bg-[#F7F8F4] px-3 py-1.5 text-xs font-medium text-[#11151B] hover:bg-[#ECEFE6] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Inbox
          </Link>
          <div className="h-4 w-px bg-[#E4E7DF]" />
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#C6F24E] text-[#11151B] font-bold text-xs">
              Z
            </span>
            <span className="font-semibold text-sm tracking-tight">Settings</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden sm:inline-block rounded-full bg-[#ECEFE6] px-2.5 py-0.5 text-[11px] font-medium text-[#3F6E0A] capitalize">
            {edition}
          </span>
          <div className="text-right hidden sm:block">
            <div className="text-xs font-medium leading-tight">{user.name}</div>
            <div className="text-[11px] text-[#66707D] font-mono leading-tight">
              {user.email}
            </div>
          </div>
          <div
            style={{ backgroundColor: avatarColor }}
            className="h-8 w-8 rounded-full text-white text-xs font-semibold flex items-center justify-center"
          >
            {initials}
          </div>
        </div>
      </header>

      <div className="flex-1 max-w-6xl w-full mx-auto flex flex-col md:flex-row gap-6 p-4 md:p-8">
        {/* Left Navigation */}
        <aside className="w-full md:w-60 shrink-0">
          <nav className="flex md:flex-col gap-1 overflow-x-auto pb-2 md:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                    active
                      ? "bg-[#11151B] text-white"
                      : "text-[#4C5562] hover:bg-[#ECEFE6] hover:text-[#11151B]"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0 space-y-5">
          {notice && (
            <div
              className={`rounded-lg px-4 py-2.5 text-xs font-medium border ${
                notice.type === "ok"
                  ? "bg-[#EFF8D8] border-[#C6F24E] text-[#2F5406]"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {notice.text}
            </div>
          )}

          {tab === "account" && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-5">
                <div>
                  <h1 className="text-lg font-semibold">Account</h1>
                  <p className="text-xs text-[#66707D] mt-0.5">
                    Manage how your name and address appear to recipients.
                  </p>
                </div>

                {/* Recipients' view preview */}
                <div className="rounded-xl border border-[#E4E7DF] bg-[#F7F8F4] p-5">
                  <div className="text-[11px] uppercase tracking-wider text-[#66707D] text-center mb-3">
                    Recipients&apos; view
                  </div>
                  <div className="max-w-md mx-auto rounded-lg border border-[#E4E7DF] bg-white px-4 py-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        style={{ backgroundColor: avatarColor }}
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                      />
                      <span className="text-sm font-semibold truncate">
                        {name || user.name}
                      </span>
                      <span className="text-xs text-[#66707D] font-mono truncate">
                        &lt;{user.email}&gt;
                      </span>
                    </div>
                    <Mail className="w-4 h-4 text-[#66707D] shrink-0" />
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#4C5562] mb-1.5">
                      Sender name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-lg border border-[#D8DDD2] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                    />
                    <p className="text-[11px] text-[#66707D] mt-1">
                      Shown next to your email address on outgoing mail.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#4C5562] mb-1.5">
                      Avatar accent
                    </label>
                    <div className="flex items-center gap-2">
                      {AVATAR_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setAvatarColor(c)}
                          style={{ backgroundColor: c }}
                          className={`h-7 w-7 rounded-full border-2 transition-transform ${
                            avatarColor === c
                              ? "border-[#C6F24E] scale-110"
                              : "border-transparent"
                          }`}
                          aria-label={`Color ${c}`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        saveProfileFields(
                          { name, avatarColor },
                          "Account profile saved"
                        )
                      }
                      className="rounded-lg bg-[#C6F24E] px-4 py-2 text-xs font-semibold text-[#11151B] hover:bg-[#b8e63b] disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save changes"}
                    </button>
                  </div>
                </div>
              </div>

              {/* Password card */}
              <div className="rounded-xl border border-[#E4E7DF] bg-white p-6">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-lg bg-[#F7F8F4] border border-[#E4E7DF] flex items-center justify-center">
                      <KeyRound className="w-4 h-4 text-[#4C5562]" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Password</div>
                      <div className="text-xs text-[#66707D]">
                        Update the sign-in password for this mailbox.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPwForm((v) => !v)}
                    className="rounded-lg border border-[#D8DDD2] px-3.5 py-1.5 text-xs font-medium hover:bg-[#F7F8F4]"
                  >
                    {showPwForm ? "Cancel" : "Change password"}
                  </button>
                </div>

                {showPwForm && (
                  <form
                    onSubmit={handleChangePassword}
                    className="mt-5 pt-5 border-t border-[#E4E7DF] space-y-3 max-w-md"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#4C5562] mb-1">
                        Current password
                      </label>
                      <input
                        type="password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#4C5562] mb-1">
                        New password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#4C5562] mb-1">
                        Confirm new password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[#4C5562]">
                      <input
                        type="checkbox"
                        checked={revokeOthers}
                        onChange={(e) => setRevokeOthers(e.target.checked)}
                      />
                      Sign out all other active sessions
                    </label>
                    <button
                      type="submit"
                      disabled={pwSaving}
                      className="rounded-lg bg-[#11151B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#232A35] disabled:opacity-50"
                    >
                      {pwSaving ? "Updating..." : "Update password"}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {tab === "appearance" && (
            <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-6">
              <div>
                <h1 className="text-lg font-semibold">Appearance</h1>
                <p className="text-xs text-[#66707D] mt-0.5">
                  Customize inbox layout, message density, and color theme.
                </p>
              </div>

              {/* Layout */}
              <div>
                <div className="text-xs font-medium text-[#4C5562] mb-2">
                  Inbox layout
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg">
                  <button
                    type="button"
                    onClick={() => updateLayout("column")}
                    className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
                      layoutMode === "column"
                        ? "border-[#11151B] bg-[#F7F8F4]"
                        : "border-[#E4E7DF] hover:bg-[#F7F8F4]"
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium">Column</div>
                      <div className="text-[11px] text-[#66707D]">
                        Split list and reading pane
                      </div>
                    </div>
                    <Columns2 className="w-5 h-5 text-[#4C5562]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLayout("row")}
                    className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
                      layoutMode === "row"
                        ? "border-[#11151B] bg-[#F7F8F4]"
                        : "border-[#E4E7DF] hover:bg-[#F7F8F4]"
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium">Row</div>
                      <div className="text-[11px] text-[#66707D]">
                        Full-width message list
                      </div>
                    </div>
                    <Rows3 className="w-5 h-5 text-[#4C5562]" />
                  </button>
                </div>
              </div>

              {/* Density */}
              <div>
                <div className="text-xs font-medium text-[#4C5562] mb-2">
                  Density
                </div>
                <div className="inline-flex rounded-lg border border-[#E4E7DF] p-1 bg-[#F7F8F4]">
                  {(["comfortable", "compact"] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => updateDensity(d)}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                        density === d
                          ? "bg-white text-[#11151B] shadow-xs"
                          : "text-[#66707D]"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              {/* Conversation view */}
              <div className="flex items-center justify-between max-w-lg py-2 border-y border-[#E4E7DF]">
                <div>
                  <div className="text-sm font-medium">Conversation view</div>
                  <div className="text-xs text-[#66707D]">
                    Group replies into a single thread in your inbox
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleConversationView}
                  className={`h-6 w-11 rounded-full transition-colors p-0.5 ${
                    conversationView ? "bg-[#C6F24E]" : "bg-[#D8DDD2]"
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-[#11151B] transition-transform ${
                      conversationView ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {/* Theme */}
              <div>
                <div className="text-xs font-medium text-[#4C5562] mb-2.5">
                  Theme
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {ZINQ_THEMES.map((t) => {
                    const active = themeId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => updateTheme(t.id)}
                        className={`rounded-xl border p-3 text-left transition-all ${
                          active
                            ? "border-[#11151B] ring-2 ring-[#C6F24E]"
                            : "border-[#E4E7DF] hover:border-[#C6CCBE]"
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-2">
                          <span
                            className="h-4 w-4 rounded-full border border-black/10"
                            style={{ backgroundColor: t.swatches[1] }}
                          />
                          <span
                            className="h-4 w-4 rounded-full border border-black/10"
                            style={{ backgroundColor: t.swatches[2] }}
                          />
                        </div>
                        <div className="text-xs font-semibold">{t.name}</div>
                        <div className="text-[11px] text-[#66707D]">{t.tagline}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === "signature" && (
            <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-5">
              <div>
                <h1 className="text-lg font-semibold">Signature & Forwarding</h1>
                <p className="text-xs text-[#66707D] mt-0.5">
                  Configure your default email signature and automatic forwarding.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4C5562] mb-1.5">
                  Email signature
                </label>
                <textarea
                  rows={5}
                  value={signature}
                  onChange={(e) => setSignature(e.target.value)}
                  placeholder="Best regards,&#10;Alex"
                  className="w-full rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4C5562] mb-1.5">
                  Forward incoming mail to
                </label>
                <input
                  type="email"
                  value={forwardTo}
                  onChange={(e) => setForwardTo(e.target.value)}
                  placeholder="Leave blank to disable forwarding"
                  className="w-full rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    saveProfileFields(
                      { signature, forwardTo },
                      "Signature and forwarding saved"
                    )
                  }
                  className="rounded-lg bg-[#C6F24E] px-4 py-2 text-xs font-semibold text-[#11151B] hover:bg-[#b8e63b] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </div>
            </div>
          )}

          {tab === "autoreply" && (
            <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-semibold">Automatic Reply</h1>
                  <p className="text-xs text-[#66707D] mt-0.5">
                    Send an automatic response when you are away.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoReplyEnabled((v) => !v)}
                  className={`h-6 w-11 rounded-full transition-colors p-0.5 ${
                    autoReplyEnabled ? "bg-[#C6F24E]" : "bg-[#D8DDD2]"
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-[#11151B] transition-transform ${
                      autoReplyEnabled ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4C5562] mb-1.5">
                  Subject
                </label>
                <input
                  type="text"
                  value={autoReplySubject}
                  onChange={(e) => setAutoReplySubject(e.target.value)}
                  placeholder="Out of office"
                  className="w-full rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4C5562] mb-1.5">
                  Message
                </label>
                <textarea
                  rows={5}
                  value={autoReplyBody}
                  onChange={(e) => setAutoReplyBody(e.target.value)}
                  placeholder="Thanks for your email. I am away and will respond when I return."
                  className="w-full rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    saveProfileFields(
                      { autoReplyEnabled, autoReplySubject, autoReplyBody },
                      "Automatic reply settings saved"
                    )
                  }
                  className="rounded-lg bg-[#C6F24E] px-4 py-2 text-xs font-semibold text-[#11151B] hover:bg-[#b8e63b] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </div>
            </div>
          )}

          {tab === "security" && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-lg bg-[#F7F8F4] border border-[#E4E7DF] flex items-center justify-center">
                      <Lock className="w-4 h-4 text-[#4C5562]" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold">
                        Two-Factor Authentication (TOTP)
                      </h2>
                      <p className="text-xs text-[#66707D]">
                        {totpEnabled
                          ? "Enabled on this account."
                          : "Protect sign-ins with an authenticator app."}
                      </p>
                    </div>
                  </div>
                  {totpEnabled ? (
                    <form onSubmit={disable2fa} className="flex items-center gap-2">
                      <input
                        type="password"
                        required
                        placeholder="Password to disable"
                        value={disablePassword}
                        onChange={(e) => setDisablePassword(e.target.value)}
                        className="rounded-lg border border-[#D8DDD2] px-2.5 py-1.5 text-xs w-40"
                      />
                      <button
                        type="submit"
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        Disable 2FA
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={start2fa}
                      className="rounded-lg bg-[#C6F24E] px-3.5 py-1.5 text-xs font-semibold text-[#11151B]"
                    >
                      Enable 2FA
                    </button>
                  )}
                </div>

                {totpSecret && (
                  <form
                    onSubmit={confirm2fa}
                    className="pt-4 border-t border-[#E4E7DF] flex flex-col sm:flex-row items-start gap-5"
                  >
                    {totpQr && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={totpQr}
                        alt="2FA QR Code"
                        className="w-36 h-36 rounded-lg border border-[#E4E7DF]"
                      />
                    )}
                    <div className="space-y-3 flex-1">
                      <div className="text-xs text-[#4C5562]">
                        Enter this secret in your authenticator app:
                      </div>
                      <code className="block rounded bg-[#F7F8F4] px-2.5 py-1.5 text-xs font-mono">
                        {totpSecret}
                      </code>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          placeholder="6-digit code"
                          value={totpCode}
                          onChange={(e) => setTotpCode(e.target.value)}
                          className="rounded-lg border border-[#D8DDD2] px-3 py-1.5 text-sm font-mono w-36"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-[#11151B] px-3.5 py-1.5 text-xs font-semibold text-white"
                        >
                          Verify & Activate
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>

              <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">Active Sessions</h2>
                  {sessions.some((s) => !s.isCurrent) && (
                    <button
                      type="button"
                      onClick={logoutOthers}
                      className="text-xs font-medium text-red-600 hover:underline"
                    >
                      Sign out other devices
                    </button>
                  )}
                </div>
                <div className="divide-y divide-[#E4E7DF]">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Laptop className="w-4 h-4 text-[#66707D] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            {s.user_agent || "Web session"}
                            {s.isCurrent && (
                              <span className="ml-2 rounded-full bg-[#EFF8D8] px-2 py-0.5 text-[10px] font-semibold text-[#3F6E0A]">
                                Current
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#66707D] font-mono">
                            {s.ip || "Unknown IP"} · Last seen {s.last_seen_at}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                  {sessions.length === 0 && (
                    <div className="py-4 text-xs text-[#66707D]">
                      No active session records found.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "apps" && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-lg font-semibold">Connect Apps & Devices</h1>
                    <p className="text-xs text-[#66707D] mt-0.5">
                      Use IMAP and SMTP to connect Apple Mail, Thunderbird, or Outlook.
                    </p>
                  </div>
                  <a
                    href="/api/autoconfig/mobileconfig"
                    className="rounded-lg bg-[#C6F24E] px-3.5 py-2 text-xs font-semibold text-[#11151B]"
                  >
                    Download Apple Mail Profile
                  </a>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {[
                    {
                      title: "Incoming (IMAP)",
                      host: mailHost,
                      port: "993 (SSL/TLS) or 143 (STARTTLS)",
                    },
                    {
                      title: "Outgoing (SMTP)",
                      host: mailHost,
                      port: "465 (SSL/TLS) or 587 (STARTTLS)",
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="rounded-lg border border-[#E4E7DF] bg-[#F7F8F4] p-4 space-y-1.5"
                    >
                      <div className="text-xs font-semibold">{item.title}</div>
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span>{item.host}</span>
                        <button
                          type="button"
                          onClick={() => copyValue(item.title, item.host)}
                          className="text-[#4C5562] hover:text-[#11151B]"
                        >
                          {copiedId === item.title ? (
                            <Check className="w-3.5 h-3.5 text-[#3F6E0A]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <div className="text-[11px] text-[#66707D] font-mono">
                        Ports: {item.port}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold">App Passwords</h2>
                  <p className="text-xs text-[#66707D]">
                    Generate dedicated credentials for external mail clients.
                  </p>
                </div>

                {createdSecret && (
                  <div className="rounded-lg border border-[#C6F24E] bg-[#EFF8D8] p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[#2F5406]">
                        Copy this password now — it will not be shown again:
                      </div>
                      <code className="text-sm font-mono text-[#11151B]">
                        {createdSecret}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue("app-secret", createdSecret)}
                      className="rounded-md bg-white px-2.5 py-1 text-xs font-medium border border-[#D8DDD2]"
                    >
                      {copiedId === "app-secret" ? "Copied" : "Copy"}
                    </button>
                  </div>
                )}

                <form onSubmit={createAppPassword} className="flex gap-2">
                  <input
                    type="text"
                    value={newAppLabel}
                    onChange={(e) => setNewAppLabel(e.target.value)}
                    placeholder="e.g. Apple Mail on MacBook"
                    className="flex-1 rounded-lg border border-[#D8DDD2] px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#11151B] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Create
                  </button>
                </form>

                <div className="divide-y divide-[#E4E7DF]">
                  {appPasswords.map((ap) => (
                    <div
                      key={ap.id}
                      className="py-2.5 flex items-center justify-between"
                    >
                      <div>
                        <div className="text-xs font-medium">{ap.label}</div>
                        <div className="text-[11px] text-[#66707D] font-mono">
                          Created {ap.created_at}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteAppPassword(ap.id)}
                        className="text-[#66707D] hover:text-red-600"
                        aria-label="Delete app password"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  {appPasswords.length === 0 && (
                    <div className="py-3 text-xs text-[#66707D]">
                      No app passwords created yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "shortcuts" && (
            <div className="rounded-xl border border-[#E4E7DF] bg-white p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-semibold">Keyboard Shortcuts</h1>
                  <p className="text-xs text-[#66707D] mt-0.5">
                    Navigate and triage mail from the keyboard.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleShortcuts}
                  className={`h-6 w-11 rounded-full transition-colors p-0.5 ${
                    shortcutsEnabled ? "bg-[#C6F24E]" : "bg-[#D8DDD2]"
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-[#11151B] transition-transform ${
                      shortcutsEnabled ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div className="divide-y divide-[#E4E7DF]">
                {SHORTCUTS.map((s) => (
                  <div
                    key={s.key}
                    className="py-2.5 flex items-center justify-between text-xs"
                  >
                    <span className="text-[#4C5562]">{s.desc}</span>
                    <kbd className="rounded border border-[#D8DDD2] bg-[#F7F8F4] px-2 py-0.5 font-mono text-[11px] font-semibold">
                      {s.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F8F4] flex items-center justify-center text-sm text-[#66707D]">
          Loading settings...
        </div>
      }
    >
      <SettingsPageInner />
    </Suspense>
  );
}
