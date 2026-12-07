"use client";

import React, { useCallback, useEffect, useState } from "react";
import type {
  DomainSummary,
  LabelItem,
  SharedInboxItem,
  UserProfile,
} from "@/lib/types";
import { applyZinqTheme, type ThemeId } from "@/lib/themes";
import { AuthView } from "@/components/AuthView";
import { WebmailApp } from "@/components/WebmailApp";

export default function HomePage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [sharedInboxes, setSharedInboxes] = useState<SharedInboxItem[]>([]);
  const [hasUsers, setHasUsers] = useState(true);
  const [allowSignup, setAllowSignup] = useState(true);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [edition, setEdition] = useState<"community" | "free" | "cloud">("community");
  const [themeId, setThemeId] = useState<ThemeId>("zinq-light");

  useEffect(() => {
    const saved =
      (localStorage.getItem("zinq_theme_id") as ThemeId) || "zinq-light";
    applyZinqTheme(saved);
    const id = requestAnimationFrame(() => setThemeId(saved));
    return () => cancelAnimationFrame(id);
  }, []);

  function handleSelectTheme(id: ThemeId) {
    setThemeId(id);
    applyZinqTheme(id);
  }

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user || null);
        setDomains(data.domains || []);
        setLabels(data.labels || []);
        setSharedInboxes(data.sharedInboxes || []);
        setHasUsers(Boolean(data.hasUsers));
        setAllowSignup(data.allowSignup !== false);
        setDemoEnabled(data.demoEnabled === true);
        if (data.edition) setEdition(data.edition);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  if (loading) {
    return (
      <div
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="min-h-screen flex items-center justify-center text-slate-400 text-sm"
      >
        Loading Zinq Mail...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        domains={domains}
        hasUsers={hasUsers}
        allowSignup={allowSignup}
        demoEnabled={demoEnabled}
        themeId={themeId}
        onSelectTheme={handleSelectTheme}
        onSuccess={loadSession}
      />
    );
  }

  return (
    <WebmailApp
      user={user}
      edition={edition}
      initialLabels={labels}
      sharedInboxes={sharedInboxes}
      themeId={themeId}
      onSelectTheme={handleSelectTheme}
      onRefreshSession={loadSession}
    />
  );
}
