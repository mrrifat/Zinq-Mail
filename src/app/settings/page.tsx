"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  AtSign,
  Ban,
  Bell,
  ChevronRight,
  Download,
  FilePenLine,
  Filter,
  FolderKanban,
  Forward,
  Keyboard,
  LayoutPanelLeft,
  Palette,
  PlaneTakeoff,
  Search,
  Shield,
  Smartphone,
  User,
  Code2,
  X,
} from "lucide-react";
import { applyZinqTheme, type ThemeId } from "@/lib/themes";
import {
  DEFAULT_USER_PREFERENCES,
  type UserPreferences,
} from "@/lib/settings/preferences";
import { SectionAccount } from "@/components/settings/SectionAccount";
import { SectionMailLayout } from "@/components/settings/SectionMailLayout";
import { SectionComposeReply } from "@/components/settings/SectionComposeReply";
import { SectionAddresses } from "@/components/settings/SectionAddresses";
import { SectionAutoReply } from "@/components/settings/SectionAutoReply";
import { SectionForwarding } from "@/components/settings/SectionForwarding";
import { SectionFiltersRules } from "@/components/settings/SectionFiltersRules";
import { SectionBlockedSafe } from "@/components/settings/SectionBlockedSafe";
import { SectionLabelsFolders } from "@/components/settings/SectionLabelsFolders";
import { SectionNotifications } from "@/components/settings/SectionNotifications";
import { SectionSecurity } from "@/components/settings/SectionSecurity";
import { SectionEmailApps } from "@/components/settings/SectionEmailApps";
import { SectionImportExport } from "@/components/settings/SectionImportExport";
import { SectionAppearance } from "@/components/settings/SectionAppearance";
import { SectionShortcuts } from "@/components/settings/SectionShortcuts";
import { SectionDevelopers } from "@/components/settings/SectionDevelopers";

type SectionId =
  | "account"
  | "layout"
  | "compose"
  | "addresses"
  | "autoreply"
  | "forwarding"
  | "rules"
  | "blockedsafe"
  | "labels"
  | "notifications"
  | "security"
  | "apps"
  | "developers"
  | "importexport"
  | "appearance"
  | "shortcuts";

interface SectionDef {
  id: SectionId;
  label: string;
  keywords: string;
  icon: typeof User;
}

const SECTIONS: SectionDef[] = [
  { id: "account", label: "Account", keywords: "name avatar timezone language date time plan storage", icon: User },
  { id: "layout", label: "Mail layout", keywords: "reading pane density conversation preview avatars mark read delete archive", icon: LayoutPanelLeft },
  { id: "compose", label: "Compose & reply", keywords: "font size rich plain signature reply all undo send later cc bcc attachment", icon: FilePenLine },
  { id: "addresses", label: "Addresses & aliases", keywords: "alias send as default from per-address", icon: AtSign },
  { id: "autoreply", label: "Automatic replies", keywords: "vacation out of office responder", icon: PlaneTakeoff },
  { id: "forwarding", label: "Forwarding", keywords: "forward copy archive delete verify", icon: Forward },
  { id: "rules", label: "Filters & rules", keywords: "sieve filter condition action folder label star", icon: Filter },
  { id: "blockedsafe", label: "Blocked & safe senders", keywords: "spam block allow safe domain sensitivity", icon: Ban },
  { id: "labels", label: "Labels & folders", keywords: "rename color reorder sidebar unread", icon: FolderKanban },
  { id: "notifications", label: "Notifications", keywords: "desktop sound digest important", icon: Bell },
  { id: "security", label: "Security", keywords: "password 2fa totp app passwords sessions activity recovery", icon: Shield },
  { id: "apps", label: "Email apps", keywords: "imap smtp autoconfig mobileconfig qr caldav carddav", icon: Smartphone },
  { id: "developers", label: "API, MCP & Webhooks", keywords: "api key rest mcp webhook developer automation", icon: Code2 },
  { id: "importexport", label: "Import & export", keywords: "gmail microsoft mbox eml migration", icon: Download },
  { id: "appearance", label: "Appearance", keywords: "theme dark mode accent", icon: Palette },
  { id: "shortcuts", label: "Keyboard shortcuts", keywords: "keys hotkeys navigation", icon: Keyboard },
];

interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  avatar_color: string;
  totp_enabled: number;
  storage_used_bytes: number;
  storage_quota_bytes: number;
  forward_to: string;
  auto_reply_enabled: number;
  auto_reply_subject: string;
  auto_reply_body: string;
}

interface ProfileFields {
  name: string;
  avatarColor: string;
  forwardTo: string;
  autoReplyEnabled: boolean;
  autoReplySubject: string;
  autoReplyBody: string;
}

const DEFAULT_PROFILE: ProfileFields = {
  name: "",
  avatarColor: "#11151B",
  forwardTo: "",
  autoReplyEnabled: false,
  autoReplySubject: "",
  autoReplyBody: "",
};

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab") as SectionId | null;

  const [activeSection, setActiveSection] = useState<SectionId>(
    rawTab && SECTIONS.some((s) => s.id === rawTab) ? rawTab : "account"
  );
  const [mobileDrillIn, setMobileDrillIn] = useState(Boolean(rawTab));
  const [searchQuery, setSearchQuery] = useState("");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [edition, setEdition] = useState("community");
  const [orgStorage, setOrgStorage] = useState({ usedBytes: 0, quotaBytes: 0 });
  const [loading, setLoading] = useState(true);

  const [savedPrefs, setSavedPrefs] = useState<UserPreferences>(
    DEFAULT_USER_PREFERENCES
  );
  const [draftPrefs, setDraftPrefs] = useState<UserPreferences>(
    DEFAULT_USER_PREFERENCES
  );
  const [savedProfile, setSavedProfile] = useState<ProfileFields>(DEFAULT_PROFILE);
  const [draftProfile, setDraftProfile] = useState<ProfileFields>(DEFAULT_PROFILE);

  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  const prefsDirty = useMemo(
    () => JSON.stringify(draftPrefs) !== JSON.stringify(savedPrefs),
    [draftPrefs, savedPrefs]
  );
  const profileDirty = useMemo(
    () => JSON.stringify(draftProfile) !== JSON.stringify(savedProfile),
    [draftProfile, savedProfile]
  );
  const isDirty = prefsDirty || profileDirty;

  useEffect(() => {
    const savedTheme =
      (localStorage.getItem("zinq_theme_id") as ThemeId) || "zinq-light";
    applyZinqTheme(savedTheme);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [meRes, prefRes] = await Promise.all([
          fetch("/api/auth/me"),
          fetch("/api/settings/preferences"),
        ]);
        const me = await meRes.json();
        if (!active) return;
        if (!me.user) {
          router.replace("/");
          return;
        }
        setUser(me.user);
        setEdition(me.edition || "community");
        if (me.orgStorage) setOrgStorage(me.orgStorage);

        const p: ProfileFields = {
          name: me.user.name || "",
          avatarColor: me.user.avatar_color || "#11151B",
          forwardTo: me.user.forward_to || "",
          autoReplyEnabled: Boolean(me.user.auto_reply_enabled),
          autoReplySubject: me.user.auto_reply_subject || "",
          autoReplyBody: me.user.auto_reply_body || "",
        };
        setSavedProfile(p);
        setDraftProfile(p);

        if (prefRes.ok) {
          const d = await prefRes.json();
          if (active && d.preferences) {
            setSavedPrefs(d.preferences);
            setDraftPrefs(d.preferences);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  function updateDraftPrefs(patch: Partial<UserPreferences>) {
    setDraftPrefs((prev) => ({ ...prev, ...patch }));
  }

  function updateDraftProfile(patch: Partial<ProfileFields>) {
    setDraftProfile((prev) => ({ ...prev, ...patch }));
  }

  async function handleSave() {
    setSaving(true);
    setBanner(null);
    try {
      if (profileDirty) {
        const pRes = await fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draftProfile),
        });
        const pData = await pRes.json();
        if (!pRes.ok) {
          setBanner({ type: "err", text: pData.error || "Could not save profile" });
          return;
        }
        if (pData.user) setUser(pData.user);
        setSavedProfile(draftProfile);
      }

      if (prefsDirty) {
        const res = await fetch("/api/settings/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draftPrefs),
        });
        const data = await res.json();
        if (!res.ok) {
          setBanner({ type: "err", text: data.error || "Could not save settings" });
          return;
        }
        setSavedPrefs(data.preferences);
        setDraftPrefs(data.preferences);
        localStorage.setItem("zinq_density", data.preferences.density);
        localStorage.setItem(
          "zinq_layout",
          data.preferences.readingPane === "off" ? "row" : "column"
        );
        localStorage.setItem(
          "zinq_conversation_view",
          String(data.preferences.conversationView)
        );
        localStorage.setItem(
          "zinq_shortcuts_enabled",
          String(data.preferences.shortcutsEnabled)
        );
      }

      setBanner({ type: "ok", text: "Settings saved" });
      setTimeout(() => setBanner(null), 3500);
    } finally {
      setSaving(false);
    }
  }

  function handleDiscard() {
    setDraftPrefs(savedPrefs);
    setDraftProfile(savedProfile);
    setBanner(null);
  }

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter(
      (s) =>
        s.label.toLowerCase().includes(q) || s.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  if (loading) {
    return (
      <div
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="min-h-screen flex items-center justify-center text-sm text-[#4B5563] dark:text-[#B4BDC8]"
      >
        Loading settings...
      </div>
    );
  }

  if (!user) return null;

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex flex-col text-[#11151B] dark:text-[#EEF1EA]"
    >
      {/* Top Bar */}
      <header
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="h-14 border-b px-4 md:px-6 flex items-center justify-between shrink-0 sticky top-0 z-30"
      >
        <div className="flex items-center gap-3">
          <Link
            href="/"
            onClick={(e) => {
              if (
                isDirty &&
                !window.confirm(
                  "You have unsaved changes. Leave settings without saving?"
                )
              ) {
                e.preventDefault();
              }
            }}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:opacity-85 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Inbox
          </Link>
          <div className="h-4 w-px bg-[var(--env-card-border)]" />
          <div className="flex items-center gap-2">
            <span
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md font-bold text-xs"
            >
              Z
            </span>
            <span className="font-[family-name:var(--font-display)] font-semibold text-sm tracking-tight">
              Settings
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="text-right hidden sm:block min-w-0">
            <div className="text-xs font-semibold truncate">
              {draftProfile.name || user.name}
            </div>
            <div className="text-[11px] font-mono text-[#4B5563] dark:text-[#B4BDC8] truncate">
              {user.email}
            </div>
          </div>
          <div
            style={{ backgroundColor: draftProfile.avatarColor || "#11151B" }}
            className="h-8 w-8 rounded-full text-white text-xs font-semibold flex items-center justify-center shrink-0"
          >
            {(draftProfile.name || user.email).slice(0, 2).toUpperCase()}
          </div>
        </div>
      </header>

      {/* Main 2-Column Outlook Shell */}
      <div className="flex-1 max-w-6xl w-full mx-auto flex flex-col md:flex-row gap-6 p-4 md:p-6">
        {/* Left Navigation Column */}
        <aside
          className={`${
            mobileDrillIn ? "hidden md:block" : "block"
          } w-full md:w-64 shrink-0 space-y-3`}
        >
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#4B5563] dark:text-[#9AA3AE]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-8 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear settings search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#4B5563] hover:text-[#11151B]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <nav aria-label="Settings sections" className="space-y-0.5">
            {filteredSections.map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(sec.id);
                    setMobileDrillIn(true);
                  }}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--env-accent)",
                          color: "var(--env-on-accent)",
                        }
                      : undefined
                  }
                  className={`w-full min-h-[44px] sm:min-h-[36px] px-3 py-2 rounded-lg text-sm font-medium flex items-center justify-between gap-2.5 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] ${
                    active
                      ? "font-semibold"
                      : "text-[#374151] dark:text-[#D1D5DB] hover:bg-black/5 dark:hover:bg-white/5"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{sec.label}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 md:hidden opacity-60 shrink-0" />
                </button>
              );
            })}
            {filteredSections.length === 0 && (
              <p className="px-3 py-4 text-xs text-[#4B5563] dark:text-[#B4BDC8]">
                No matching settings found.
              </p>
            )}
          </nav>
        </aside>

        {/* Right Options Column */}
        <main
          className={`${
            mobileDrillIn ? "block" : "hidden md:block"
          } flex-1 min-w-0 pb-24`}
        >
          <div className="md:hidden mb-4">
            <button
              type="button"
              onClick={() => setMobileDrillIn(false)}
              className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-[#11151B] dark:text-[#EEF1EA]"
            >
              <ArrowLeft className="w-4 h-4" />
              All sections
            </button>
          </div>

          {banner && (
            <div
              role="status"
              className={`mb-4 rounded-lg px-4 py-2.5 text-xs font-medium border ${
                banner.type === "ok"
                  ? "bg-[#EFF8D8] border-[#E8693A] text-[#1F3A03]"
                  : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200"
              }`}
            >
              {banner.text}
            </div>
          )}

          {activeSection === "account" && (
            <SectionAccount
              user={user}
              edition={edition}
              orgStorage={orgStorage}
              displayName={draftProfile.name}
              avatarColor={draftProfile.avatarColor}
              onProfileChange={updateDraftProfile}
              prefs={draftPrefs}
              onPrefsChange={updateDraftPrefs}
            />
          )}
          {activeSection === "layout" && (
            <SectionMailLayout prefs={draftPrefs} onChange={updateDraftPrefs} />
          )}
          {activeSection === "compose" && (
            <SectionComposeReply prefs={draftPrefs} onChange={updateDraftPrefs} />
          )}
          {activeSection === "addresses" && (
            <SectionAddresses
              userRole={user.role}
              prefs={draftPrefs}
              onChange={updateDraftPrefs}
            />
          )}
          {activeSection === "autoreply" && (
            <SectionAutoReply
              enabled={draftProfile.autoReplyEnabled}
              subject={draftProfile.autoReplySubject}
              body={draftProfile.autoReplyBody}
              onServerChange={updateDraftProfile}
              prefs={draftPrefs}
              onPrefsChange={updateDraftPrefs}
            />
          )}
          {activeSection === "forwarding" && (
            <SectionForwarding
              forwardTo={draftProfile.forwardTo}
              onForwardChange={(forwardTo) => updateDraftProfile({ forwardTo })}
              prefs={draftPrefs}
              onPrefsChange={updateDraftPrefs}
            />
          )}
          {activeSection === "rules" && <SectionFiltersRules />}
          {activeSection === "blockedsafe" && (
            <SectionBlockedSafe prefs={draftPrefs} onChange={updateDraftPrefs} />
          )}
          {activeSection === "labels" && (
            <SectionLabelsFolders
              prefs={draftPrefs}
              onPrefsChange={updateDraftPrefs}
            />
          )}
          {activeSection === "notifications" && (
            <SectionNotifications prefs={draftPrefs} onChange={updateDraftPrefs} />
          )}
          {activeSection === "security" && (
            <SectionSecurity
              initialTotpEnabled={Boolean(user.totp_enabled)}
              prefs={draftPrefs}
              onPrefsChange={updateDraftPrefs}
            />
          )}
          {activeSection === "apps" && <SectionEmailApps userEmail={user.email} />}
          {activeSection === "developers" && <SectionDevelopers />}
          {activeSection === "importexport" && (
            <SectionImportExport userRole={user.role} />
          )}
          {activeSection === "appearance" && (
            <SectionAppearance prefs={draftPrefs} onChange={updateDraftPrefs} />
          )}
          {activeSection === "shortcuts" && (
            <SectionShortcuts prefs={draftPrefs} onChange={updateDraftPrefs} />
          )}

          {/* Sticky Save / Discard Bar (only appears when dirty) */}
          {isDirty && (
            <div
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="fixed bottom-4 left-4 right-4 md:left-auto md:right-8 md:w-[calc(100%-22rem)] max-w-3xl rounded-xl border shadow-xl px-4 py-3 flex items-center justify-between gap-3 z-40"
            >
              <span className="text-xs sm:text-sm font-medium">
                You have unsaved changes
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDiscard}
                  disabled={saving}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 rounded-lg border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  style={{
                    backgroundColor: "var(--env-accent)",
                    color: "var(--env-on-accent)",
                  }}
                  className="min-h-[44px] sm:min-h-[34px] px-4 py-1.5 rounded-lg text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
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
        <div className="min-h-screen flex items-center justify-center text-sm text-[#4B5563]">
          Loading settings...
        </div>
      }
    >
      <SettingsPageInner />
    </Suspense>
  );
}
