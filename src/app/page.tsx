"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { DomainSummary, LabelItem, UserProfile } from "@/lib/types";
import { applyEnveloTheme, type ThemeId } from "@/lib/themes";
import { AuthView } from "@/components/AuthView";
import { WebmailApp } from "@/components/WebmailApp";

export default function HomePage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [hasUsers, setHasUsers] = useState(true);
  const [allowSignup, setAllowSignup] = useState(true);
  const [themeId, setThemeId] = useState<ThemeId>("obsidian");

  useEffect(() => {
    const saved =
      (localStorage.getItem("envelo_theme_id") as ThemeId) || "obsidian";
    applyEnveloTheme(saved);
    const id = requestAnimationFrame(() => setThemeId(saved));
    return () => cancelAnimationFrame(id);
  }, []);

  function handleSelectTheme(id: ThemeId) {
    setThemeId(id);
    applyEnveloTheme(id);
  }

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user || null);
        setDomains(data.domains || []);
        setLabels(data.labels || []);
        setHasUsers(Boolean(data.hasUsers));
        setAllowSignup(data.allowSignup !== false);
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
        Loading Envelo...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        domains={domains}
        hasUsers={hasUsers}
        allowSignup={allowSignup}
        themeId={themeId}
        onSelectTheme={handleSelectTheme}
        onSuccess={loadSession}
      />
    );
  }

  return (
    <WebmailApp
      user={user}
      initialLabels={labels}
      themeId={themeId}
      onSelectTheme={handleSelectTheme}
      onRefreshSession={loadSession}
    />
  );
}
