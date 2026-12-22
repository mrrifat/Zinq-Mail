"use client";

import React, { useCallback, useEffect, useState } from "react";
import type {
  DomainSummary,
  LabelItem,
  SharedInboxItem,
  UserProfile,
} from "@/lib/types";
import type { CompanyBranding } from "@/lib/company-look";
import { applyZinqTheme, resolveActiveTheme, syncCompanyBranding, type ThemeId } from "@/lib/themes";
import { loadSavedSession, saveSession } from "@/lib/offline/offline-mail";
import { AuthView } from "@/components/AuthView";
import { WebmailApp } from "@/components/WebmailApp";

export default function HomePage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [orgLabels, setOrgLabels] = useState<LabelItem[]>([]);
  const [sharedInboxes, setSharedInboxes] = useState<SharedInboxItem[]>([]);
  const [hasUsers, setHasUsers] = useState(true);
  const [allowSignup, setAllowSignup] = useState(true);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [edition, setEdition] = useState<"community" | "free" | "cloud">("community");
  const [planLabel, setPlanLabel] = useState("");
  const [individualTier, setIndividualTier] = useState<"free" | "personal" | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [companyBranding, setCompanyBranding] = useState<CompanyBranding | null>(null);
  const [passkeysWorkHere, setPasskeysWorkHere] = useState(true);
  const [userAvatarUrl, setUserAvatarUrl] = useState("");
  const [themeId, setThemeId] = useState<ThemeId>("zinq-light");
  // /login?add=1: sign in to another account while keeping this one (account switching).
  const [addingAccount, setAddingAccount] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (new URLSearchParams(window.location.search).get("add") === "1") setAddingAccount(true);
  }, []);

  useEffect(() => {
    const saved = resolveActiveTheme();
    applyZinqTheme(saved);
    const id = requestAnimationFrame(() => setThemeId(saved));

    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onSystemChange = () => {
      if (localStorage.getItem("zinq_follow_system_dark") === "true") {
        const next = resolveActiveTheme();
        applyZinqTheme(next);
        setThemeId(next);
      }
    };
    mq?.addEventListener?.("change", onSystemChange);
    return () => {
      cancelAnimationFrame(id);
      mq?.removeEventListener?.("change", onSystemChange);
    };
  }, []);

  function handleSelectTheme(id: ThemeId) {
    setThemeId(id);
    applyZinqTheme(id);
  }

  const loadSession = useCallback(async () => {
    try {
      // No connection: open with the copy kept on this device, if there is one.
      const res = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
      if (!res || res.ok) {
        const data = res ? await res.json() : await loadSavedSession();
        if (!data) return;
        if (res) await saveSession({ ...data, siteHintUrl: undefined });
        // Once per browser, pass through the other Zinq sites so their menus know someone is signed in.
        if (data.user && typeof data.siteHintUrl === "string") {
          try {
            if (localStorage.getItem("zinq_sites_told") !== "1") {
              localStorage.setItem("zinq_sites_told", "1");
              window.location.assign(data.siteHintUrl);
              return;
            }
          } catch {}
        }
        setUser(data.user || null);
        setDomains(data.domains || []);
        setLabels(data.labels || []);
        setOrgLabels(data.orgLabels || []);
        setSharedInboxes(data.sharedInboxes || []);
        setHasUsers(Boolean(data.hasUsers));
        setAllowSignup(data.allowSignup !== false);
        setDemoEnabled(data.demoEnabled === true);
        setIsPlatformAdmin(data.isPlatformAdmin === true);
        setPasskeysWorkHere(data.passkeysWorkHere !== false);
        setCompanyBranding(data.companyBranding || null);
        syncCompanyBranding(data.companyBranding);
        setUserAvatarUrl(data.userAvatarUrl || "");
        if (data.edition) setEdition(data.edition);
        setPlanLabel(typeof data.planLabel === "string" ? data.planLabel : "");
        setIndividualTier(data.individualTier === "free" || data.individualTier === "personal" ? data.individualTier : null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
    // Back online: check the session again, in case it ended meanwhile.
    window.addEventListener("online", loadSession);
    return () => window.removeEventListener("online", loadSession);
  }, [loadSession]);

  if (loading) {
    return (
      <div
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="min-h-screen flex flex-col items-center justify-center gap-3 text-sm text-[var(--env-muted)]"
      >
        <img
          src="/zinq-mark.svg"
          alt="Zinq Mail"
          className="h-9 w-9 animate-pulse"
        />
        <span className="text-[13px] font-medium tracking-tight">
          Loading Zinq Mail
        </span>
      </div>
    );
  }

  if (!user || addingAccount) {
    return (
      <AuthView
        domains={domains}
        hasUsers={hasUsers}
        allowSignup={allowSignup}
        demoEnabled={demoEnabled}
        companyBranding={addingAccount ? null : companyBranding}
        passkeysWorkHere={passkeysWorkHere}
        themeId={themeId}
        onSelectTheme={handleSelectTheme}
        onSuccess={() => {
          if (addingAccount) {
            window.history.replaceState(null, "", "/");
            setAddingAccount(false);
          }
          void loadSession();
        }}
      />
    );
  }

  return (
    <WebmailApp
      user={user}
      edition={edition}
      planLabel={planLabel}
      individualTier={individualTier}
      isPlatformAdmin={isPlatformAdmin}
      companyBranding={companyBranding}
      userAvatarUrl={userAvatarUrl}
      initialLabels={labels}
      initialOrgLabels={orgLabels}
      sharedInboxes={sharedInboxes}
      themeId={themeId}
      onSelectTheme={handleSelectTheme}
      onRefreshSession={loadSession}
    />
  );
}
