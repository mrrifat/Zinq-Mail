"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import type { DomainSummary, UserProfile } from "@/lib/types";
import { applyZinqTheme, resolveActiveTheme, type ThemeId } from "@/lib/themes";
import { AuthView } from "@/components/AuthView";

interface ClientInfo {
  client_id: string;
  client_name: string;
  redirect_uri: string;
  scopes: Array<{ id: string; label: string }>;
}

function OAuthAuthorizeInner() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get("client_id") || "";
  const redirectUri = searchParams.get("redirect_uri") || "";
  const responseType = searchParams.get("response_type") || "code";
  const scope = searchParams.get("scope") || "";
  const state = searchParams.get("state") || "";
  const codeChallenge = searchParams.get("code_challenge") || "";
  const codeChallengeMethod = searchParams.get("code_challenge_method") || "";

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [hasUsers, setHasUsers] = useState(true);
  const [allowSignup, setAllowSignup] = useState(true);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [themeId, setThemeId] = useState<ThemeId>("zinq-light");

  const [clientInfo, setClientInfo] = useState<ClientInfo | null>(null);
  const [clientError, setClientError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    const saved = resolveActiveTheme();
    applyZinqTheme(saved);
    const id = requestAnimationFrame(() => setThemeId(saved));
    return () => cancelAnimationFrame(id);
  }, []);

  function handleSelectTheme(id: ThemeId) {
    setThemeId(id);
    applyZinqTheme(id);
  }

  const loadAll = useCallback(async () => {
    try {
      const [meRes, clientRes] = await Promise.all([
        fetch("/api/auth/me", { cache: "no-store" }),
        fetch(
          `/api/oauth/client?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=${encodeURIComponent(responseType)}&scope=${encodeURIComponent(scope)}`,
          { cache: "no-store" }
        ),
      ]);

      if (meRes.ok) {
        const me = await meRes.json();
        setUser(me.user || null);
        setDomains(me.domains || []);
        setHasUsers(Boolean(me.hasUsers));
        setAllowSignup(me.allowSignup !== false);
        setDemoEnabled(me.demoEnabled === true);
      }

      if (clientRes.ok) {
        setClientInfo(await clientRes.json());
        setClientError("");
      } else {
        const err = await clientRes.json().catch(() => ({}));
        setClientError(err.error || "Invalid OAuth authorization request");
      }
    } finally {
      setLoading(false);
    }
  }, [clientId, redirectUri, responseType, scope]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function decide(decision: "allow" | "deny") {
    setSubmitting(true);
    setSubmitError("");
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          redirect_uri: redirectUri,
          scope,
          state,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
          decision,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.redirectTo) {
        setSubmitError(data.error || "Failed to complete authorization");
        setSubmitting(false);
        return;
      }
      window.location.href = data.redirectTo;
    } catch {
      setSubmitError("Network error while authorizing");
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="min-h-screen flex items-center justify-center text-sm text-[var(--env-muted)]"
      >
        Loading Zinq Mail...
      </div>
    );
  }

  if (clientError) {
    return (
      <div
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="min-h-screen flex items-center justify-center p-4"
      >
        <div
          style={{
            backgroundColor: "var(--env-card-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="w-full max-w-md rounded-2xl border p-6 space-y-3 text-center"
        >
          <XCircle className="w-8 h-8 text-red-500 mx-auto" />
          <h1 className="text-base font-semibold">Invalid authorization request</h1>
          <p className="text-xs text-[var(--env-muted)]">{clientError}</p>
        </div>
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
        onSuccess={loadAll}
      />
    );
  }

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex items-center justify-center p-4"
    >
      <div
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="w-full max-w-md rounded-2xl border p-6 shadow-sm space-y-5"
      >
        <div className="flex items-center gap-3">
          <div
            style={{ backgroundColor: "var(--env-accent)", color: "var(--env-on-accent)" }}
            className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
          >
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold truncate">
              Authorize {clientInfo?.client_name || "MCP Client"}
            </h1>
            <p className="text-xs text-[var(--env-muted)] truncate">
              Signed in as <span className="font-medium text-current">{user.email}</span>
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-black/10 dark:border-white/10 p-3.5 space-y-2.5 text-xs">
          <div className="font-semibold text-[11px] uppercase tracking-wider text-[var(--env-muted)]">
            This app will be able to:
          </div>
          <ul className="space-y-2">
            {(clientInfo?.scopes || []).map((s) => (
              <li key={s.id} className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{s.label}</span>
              </li>
            ))}
          </ul>
        </div>

        {submitError && (
          <p className="text-xs text-red-600 dark:text-red-400">{submitError}</p>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void decide("deny")}
            className="flex-1 rounded-xl border border-black/15 dark:border-white/15 px-4 py-2.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50"
          >
            Deny
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void decide("allow")}
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="flex-1 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-50"
          >
            {submitting ? "Authorizing..." : "Allow access"}
          </button>
        </div>

        <p className="text-[11px] text-center text-[var(--env-muted)]">
          You can revoke this app anytime in Settings → API, MCP &amp; Webhooks.
        </p>
      </div>
    </div>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <Suspense
      fallback={
        <div
          style={{ backgroundColor: "var(--env-canvas-bg)" }}
          className="min-h-screen flex items-center justify-center text-sm text-[var(--env-muted)]"
        >
          Loading...
        </div>
      }
    >
      <OAuthAuthorizeInner />
    </Suspense>
  );
}
