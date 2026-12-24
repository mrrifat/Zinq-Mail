"use client";

import { applyDateDisplay } from "@/lib/date-display";
import { useLocale, useTranslations } from "next-intl";
import { localeDir } from "@/i18n/locales";
import { syncLocaleCookie } from "@/i18n/client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  AtSign,
  Check,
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
  EyeOff,
  Smartphone,
  User,
  Code2,
  X,
} from "lucide-react";
import { getAvatarColor, getInitials } from "@/lib/avatar";
import { applyZinqTheme, resolveActiveTheme, resolveStarlightMode, syncCompanyBranding, systemThemeIdFor, type ThemeId } from "@/lib/themes";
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
import { SectionPrivacy } from "@/components/settings/SectionPrivacy";
import { SectionLabelsFolders } from "@/components/settings/SectionLabelsFolders";
import { SectionNotifications } from "@/components/settings/SectionNotifications";
import { SectionSecurity } from "@/components/settings/SectionSecurity";
import { SectionEmailApps } from "@/components/settings/SectionEmailApps";
import { SectionImportExport } from "@/components/settings/SectionImportExport";
import { applyMotion } from "@/lib/motion";
import { SectionAppearance } from "@/components/settings/SectionAppearance";
import { SectionShortcuts } from "@/components/settings/SectionShortcuts";
import { SectionDevelopers } from "@/components/settings/SectionDevelopers";
import { ActionButton, Notice } from "@/components/settings/SettingsUi";
import { sendRequest } from "@/lib/client-request";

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
  | "privacy"
  | "apps"
  | "developers"
  | "importexport"
  | "appearance"
  | "shortcuts";

type SectionGroup = "General" | "Mail & Workflow" | "Security & Apps" | "Data & Developers";

interface SectionDef {
  id: SectionId;
  label: string;
  group: SectionGroup;
  keywords: string;
  icon: typeof User;
}

const SECTION_GROUPS: SectionGroup[] = [
  "General",
  "Mail & Workflow",
  "Security & Apps",
  "Data & Developers",
];

/** Message keys (settingsNav.group.*) for the group headings. */
const GROUP_KEYS: Record<SectionGroup, string> = {
  General: "general",
  "Mail & Workflow": "mail",
  "Security & Apps": "securityApps",
  "Data & Developers": "dataDevelopers",
};

const SECTIONS: SectionDef[] = [
  { id: "account", label: "Account", group: "General", keywords: "name avatar timezone language date time plan storage", icon: User },
  { id: "appearance", label: "Appearance", group: "General", keywords: "theme dark mode accent cream motion animation reduced movement", icon: Palette },
  { id: "notifications", label: "Notifications", group: "General", keywords: "desktop sound digest important", icon: Bell },
  { id: "shortcuts", label: "Keyboard shortcuts", group: "General", keywords: "keys hotkeys navigation", icon: Keyboard },
  { id: "layout", label: "Mail layout", group: "Mail & Workflow", keywords: "reading pane density conversation preview avatars mark read delete archive", icon: LayoutPanelLeft },
  { id: "compose", label: "Compose & reply", group: "Mail & Workflow", keywords: "font size rich plain signature reply all undo send later cc bcc attachment", icon: FilePenLine },
  { id: "addresses", label: "Addresses & aliases", group: "Mail & Workflow", keywords: "alias aliases send as default from per-address signature personal plan upgrade billing subscription payment invoices card cancel renew renewal storage throwaway disposable tagged plus address booking page domain organisation organization", icon: AtSign },
  { id: "labels", label: "Labels & folders", group: "Mail & Workflow", keywords: "rename color reorder sidebar unread", icon: FolderKanban },
  { id: "autoreply", label: "Automatic replies", group: "Mail & Workflow", keywords: "vacation out of office responder", icon: PlaneTakeoff },
  { id: "forwarding", label: "Forwarding", group: "Mail & Workflow", keywords: "forward copy archive delete verify", icon: Forward },
  { id: "rules", label: "Filters & rules", group: "Mail & Workflow", keywords: "sieve filter condition action folder label star", icon: Filter },
  { id: "blockedsafe", label: "Blocked & safe senders", group: "Mail & Workflow", keywords: "spam block allow safe domain sensitivity screener first-time new senders", icon: Ban },
  { id: "security", label: "Security", group: "Security & Apps", keywords: "password 2fa totp passkey app passwords sessions activity recovery", icon: Shield },
  { id: "privacy", label: "Privacy", group: "Security & Apps", keywords: "trackers tracking pixels images proxy report spy links clicks", icon: EyeOff },
  { id: "apps", label: "Email apps", group: "Security & Apps", keywords: "imap smtp autoconfig mobileconfig qr caldav carddav apple mail thunderbird outlook phone desktop app password personal upgrade", icon: Smartphone },
  { id: "developers", label: "API, MCP & webhooks", group: "Data & Developers", keywords: "api key rest mcp webhook developer automation", icon: Code2 },
  { id: "importexport", label: "Import & export", group: "Data & Developers", keywords: "gmail microsoft mbox eml migration", icon: Download },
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
  const dir = localeDir(useLocale());
  const tNav = useTranslations("settingsNav");
  const t = useTranslations("settings");
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab") as SectionId | null;

  // The open section lives in the URL, so links like ?tab=security work from anywhere
  // and a reload keeps you where you were.
  const activeSection: SectionId =
    rawTab && SECTIONS.some((s) => s.id === rawTab) ? rawTab : "account";
  function setActiveSection(id: SectionId) {
    if (id !== activeSection) router.replace(`/settings?tab=${id}`, { scroll: false });
  }
  const [mobileDrillIn, setMobileDrillIn] = useState(Boolean(rawTab));
  const [searchQuery, setSearchQuery] = useState("");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [edition, setEdition] = useState("community");
  const [planLabel, setPlanLabel] = useState("");
  const [individualTier, setIndividualTier] = useState<"free" | "personal" | null>(null);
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
  const [avatarUrl, setAvatarUrl] = useState("");
  const mainRef = useRef<HTMLElement | null>(null);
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
    applyZinqTheme(resolveActiveTheme(), { persist: false });
  }, []);

  useEffect(() => {
    if (!loading) applyMotion(draftPrefs.motion, false);
  }, [loading, draftPrefs.motion]);

  const savedPrefsRef = useRef(savedPrefs);
  useEffect(() => {
    savedPrefsRef.current = savedPrefs;
  }, [savedPrefs]);

  useEffect(() => {
    if (loading) return;
    const previewId: ThemeId = draftPrefs.followSystemDark
      ? systemThemeIdFor(draftPrefs.themeId as ThemeId)
      : (draftPrefs.themeId as ThemeId);
    applyZinqTheme(previewId, { persist: false });
  }, [loading, draftPrefs.themeId, draftPrefs.followSystemDark]);

  useEffect(() => {
    return () => {
      const p = savedPrefsRef.current;
      applyMotion(p.motion);
      const savedId: ThemeId = p.followSystemDark
        ? systemThemeIdFor(p.themeId as ThemeId)
        : (p.themeId as ThemeId);
      applyZinqTheme(savedId, { persist: false });
    };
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
        syncCompanyBranding(me.companyBranding);
        setEdition(me.edition || "community");
        setPlanLabel(typeof me.planLabel === "string" ? me.planLabel : "");
        setIndividualTier(me.individualTier === "free" || me.individualTier === "personal" ? me.individualTier : null);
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
            syncLocaleCookie(d.preferences.language);
            applyDateDisplay(d.preferences);
            // Match the inbox's device appearance rather than an older account preference.
            const deviceAppearance = localStorage.getItem("zinq_theme_id")
              ? { themeId: resolveActiveTheme(), followSystemDark: resolveStarlightMode() === "system" }
              : null;
            const prefs = deviceAppearance ? { ...d.preferences, ...deviceAppearance } : d.preferences;
            setSavedPrefs(prefs);
            setDraftPrefs(prefs);
            if (deviceAppearance && (deviceAppearance.themeId !== d.preferences.themeId || deviceAppearance.followSystemDark !== Boolean(d.preferences.followSystemDark))) {
              void fetch("/api/settings/preferences", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(deviceAppearance),
              }).catch(() => {});
            }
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
    fetch("/api/settings/avatar")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.avatarDataUrl === "string") setAvatarUrl(d.avatarDataUrl);
      })
      .catch(() => {});
    const onChanged = (e: Event) => setAvatarUrl(String((e as CustomEvent).detail || ""));
    window.addEventListener("zinq:avatar-changed", onChanged);
    return () => window.removeEventListener("zinq:avatar-changed", onChanged);
  }, []);

  // Each section opens at its top, not where the last one was scrolled to.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [activeSection]);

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
        const pRes = await sendRequest("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draftProfile),
        });
        const pData = await pRes.json();
        if (!pRes.ok) {
          setBanner({ type: "err", text: pData.error || t("couldNotSaveProfile") });
          return;
        }
        if (pData.user) setUser(pData.user);
        setSavedProfile(draftProfile);
      }

      if (prefsDirty) {
        const res = await sendRequest("/api/settings/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draftPrefs),
        });
        const data = await res.json();
        if (!res.ok) {
          setBanner({ type: "err", text: data.error || t("couldNotSaveSettings") });
          return;
        }
        applyMotion(data.preferences.motion);
        applyDateDisplay(data.preferences);
        setSavedPrefs(data.preferences);
        setDraftPrefs(data.preferences);
        syncLocaleCookie(data.preferences.language);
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
        localStorage.setItem(
          "zinq_follow_system_dark",
          String(Boolean(data.preferences.followSystemDark))
        );
        if (data.preferences.followSystemDark) {
          applyZinqTheme(systemThemeIdFor(data.preferences.themeId));
        } else if (data.preferences.themeId) {
          applyZinqTheme(data.preferences.themeId);
        }
      }

      setBanner({ type: "ok", text: t("settingsSaved") });
      setTimeout(() => setBanner((b) => (b?.type === "ok" ? null : b)), 3000);
    } catch {
      setBanner({ type: "err", text: t("couldNotSaveSettingsYour") });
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
    const words = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return SECTIONS;
    return SECTIONS.filter((s) => {
      const haystack = `${s.label} ${tNav(s.id)} ${s.keywords}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [searchQuery]);

  if (loading) {
    return (
      <div
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="h-dvh flex flex-col"
        dir={dir}
        aria-busy="true"
        aria-label={t("loadingSettings2")}
      >
        <div className="h-16 px-4 md:px-6 flex items-center gap-3">
          <div className="h-9 w-24 rounded-full bg-[var(--env-row-hover)] animate-pulse" />
          <div className="h-5 w-24 rounded-md bg-[var(--env-row-hover)] animate-pulse" />
        </div>
        <div className="flex-1 flex gap-3 px-3 pb-3 min-h-0">
          <div className="hidden md:flex w-60 flex-col gap-2 pt-1">
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} className="h-9 rounded-full bg-[var(--env-row-hover)] animate-pulse" />
            ))}
          </div>
          <div
            style={{ backgroundColor: "var(--env-card-bg)", boxShadow: "var(--sl-shadow-soft)" }}
            className="flex-1 rounded-3xl p-6 md:p-8"
          >
            <div className="mx-auto max-w-3xl space-y-4">
              <div className="h-7 w-48 rounded-md bg-[var(--env-row-hover)] animate-pulse" />
              <div className="h-4 w-80 max-w-full rounded-md bg-[var(--env-row-hover)] animate-pulse" />
              <div className="h-24 w-full rounded-2xl bg-[var(--env-row-hover)] animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const avatarBg = getAvatarColor(draftProfile.avatarColor, user.email);

  return (
    <div
      dir={dir}
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-dvh md:h-dvh flex flex-col text-[var(--env-text)] md:overflow-hidden"
    >
      {/* Top Bar */}
      <header className="h-16 px-3 md:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            onClick={(e) => {
              if (
                isDirty &&
                !window.confirm(
                  t("youHaveUnsavedChangesLeave")
                )
              ) {
                e.preventDefault();
              }
            }}
            style={{
              backgroundColor: "var(--env-card-bg)",
              boxShadow: "var(--sl-shadow-soft)",
              borderColor: "var(--env-card-border)",
            }}
            className="zinq-press inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium text-[var(--env-text)] hover:bg-[var(--env-row-hover)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)]"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />{t("inbox")}</Link>
          <h1 className="text-lg md:text-xl font-semibold tracking-tight truncate">{t("settings")}</h1>
        </div>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="text-right hidden sm:block min-w-0">
            <div className="text-sm font-medium truncate">
              {draftProfile.name || user.name}
            </div>
            <div className="text-xs text-[var(--env-muted)] truncate">
              {user.email}
            </div>
          </div>
          {avatarUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={avatarUrl}
              alt=""
              className="size-9 rounded-full object-cover shrink-0"
            />
          ) : (
            <div
              style={{ backgroundColor: avatarBg }}
              className="size-9 rounded-full text-xs font-semibold text-white flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              {getInitials(draftProfile.name || user.name, user.email)}
            </div>
          )}
        </div>
      </header>

      {/* Main 2-Column Settings Shell */}
      <div className="flex-1 w-full flex flex-col md:flex-row gap-3 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:min-h-0">
        {/* Left Navigation Column */}
        <aside
          className={`${
            mobileDrillIn ? "hidden md:flex" : "flex"
          } w-full md:w-60 shrink-0 flex-col gap-3 md:min-h-0`}
        >
          <div
            className="relative flex h-10 shrink-0 items-center gap-2 rounded-full border border-transparent bg-[var(--sl-muted,var(--env-row-hover))] px-3.5 text-[var(--env-muted)] focus-within:border-[var(--env-accent)]/45 focus-within:bg-[var(--env-card-bg)] focus-within:ring-3 focus-within:ring-[var(--env-accent)]/15 transition duration-200"
          >
            <Search className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || filteredSections.length === 0) return;
                e.preventDefault();
                const first = filteredSections[0];
                if (first) {
                  setActiveSection(first.id);
                  setMobileDrillIn(true);
                }
              }}
              placeholder={t("searchSettings")}
              aria-label={t("searchSettings")}
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[var(--env-text)] outline-none placeholder:text-[var(--env-muted)] [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label={t("clearSettingsSearch")}
                className="p-1 rounded-full text-[var(--env-muted)] hover:text-current cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <nav aria-label={t("settingsSections")} className="flex flex-col gap-1 md:flex-1 md:min-h-0 md:overflow-y-auto overflow-x-hidden px-1 -mx-1 py-0.5 pb-4">
            {(searchQuery.trim() ? [null] : SECTION_GROUPS).map((group) => {
              const items = group
                ? filteredSections.filter((s) => s.group === group)
                : filteredSections;
              if (items.length === 0) return null;
              return (
                <div key={group ?? "search"} className="flex flex-col gap-0.5 shrink-0">
                  {group && (
                    <div className="px-3.5 pt-3 pb-1 text-[12px] font-medium text-[var(--env-muted)]">
                      {tNav(`group.${GROUP_KEYS[group]}`)}
                    </div>
                  )}
                  {items.map((sec) => {
                    const Icon = sec.icon;
                    const active = activeSection === sec.id;
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => {
                          setActiveSection(sec.id);
                          setMobileDrillIn(true);
                        }}
                        style={
                          active
                            ? {
                                backgroundColor: "var(--env-card-bg)",
                                boxShadow: "var(--sl-shadow-soft)",
                              }
                            : undefined
                        }
                        className={`flex h-11 md:h-10 shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-full px-3.5 text-sm transition-[background-color,color,box-shadow] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] ${
                          active
                            ? "font-medium text-[var(--env-accent-ink)] md:text-[var(--env-accent-ink)]"
                            : "text-[var(--sl-ink-secondary,var(--env-muted))] hover:bg-[var(--env-sidebar-hover)] hover:text-[var(--env-text)]"
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon
                            className="w-[18px] h-[18px] shrink-0"
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{tNav(sec.id)}</span>
                        </span>
                        <ChevronRight className="w-4 h-4 md:hidden opacity-60 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {filteredSections.length === 0 && (
              <p className="px-3.5 py-4 text-[13px] text-[var(--env-muted)]">{t("noSettingsMatchTrim", { trim: searchQuery.trim() })}</p>
            )}
          </nav>
        </aside>

        {/* Right Options Column */}
        <main
          ref={mainRef}
          style={{
            backgroundColor: "var(--env-card-bg)",
            boxShadow: "var(--sl-shadow-soft)",
          }}
          className={`${
            mobileDrillIn ? "flex" : "hidden md:flex"
          } flex-col flex-1 min-w-0 md:min-h-0 rounded-3xl md:overflow-y-auto md:overscroll-contain`}
        >
          <div className="zinq-surface-enter mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-8 md:px-8 md:pt-8" key={activeSection}>
          <div className="md:hidden mb-3">
            <button
              type="button"
              onClick={() => setMobileDrillIn(false)}
              className="min-h-[44px] -ml-1 inline-flex items-center gap-1.5 rounded-full px-1 text-sm font-medium text-[var(--env-muted)] hover:text-[var(--env-text)]"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />{t("allSettings")}</button>
          </div>

          {banner?.type === "err" && (
            <Notice tone="err" className="mb-5">
              {banner.text}
            </Notice>
          )}

          {activeSection === "account" && (
            <SectionAccount
              user={user}
              edition={edition}
              planLabel={planLabel}
              individualTier={individualTier}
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
          {activeSection === "privacy" && (
            <SectionPrivacy prefs={draftPrefs} onChange={updateDraftPrefs} />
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
          </div>

          {/* Save / Discard bar: sticks to the bottom of the panel while there are unsaved changes */}
          {(isDirty || banner?.type === "ok") && (
            <div className="sticky bottom-0 z-30 mt-auto px-3 pb-3 md:px-6 md:pb-5 pointer-events-none">
              <div
                style={{
                  backgroundColor: "var(--env-card-bg)",
                  boxShadow: "var(--sl-shadow-float)",
                  borderColor: "var(--env-card-border)",
                }}
                className="zinq-popover origin-bottom pointer-events-auto mx-auto max-w-3xl rounded-2xl sm:rounded-full border pl-4 pr-2 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3"
                role="region"
                aria-label={t("saveChanges")}
              >
                {isDirty ? (
                  <>
                    <span className="text-[13px] sm:text-sm font-medium">{t("youHaveUnsavedChanges")}</span>
                    <div className="flex items-center gap-2">
                      <ActionButton
                        variant="ghost"
                        onClick={handleDiscard}
                        disabled={saving}
                      >{t("discard")}</ActionButton>
                      <ActionButton
                        variant="primary"
                        onClick={handleSave}
                        disabled={saving}
                      >
                        {saving ? t("saving") : t("saveChanges")}
                      </ActionButton>
                    </div>
                  </>
                ) : (
                  <span role="status" className="min-h-9 inline-flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                    <Check className="w-4 h-4" strokeWidth={2} />
                    {banner?.text}
                  </span>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const t = useTranslations("settings");
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm text-[#4B5563]">{t("loadingSettings")}</div>
      }
    >
      <SettingsPageInner />
    </Suspense>
  );
}
