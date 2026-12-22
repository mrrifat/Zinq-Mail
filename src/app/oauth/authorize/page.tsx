"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarPlus, Mail, Send, Users, type LucideIcon } from "lucide-react";
import type { DomainSummary, UserProfile } from "@/lib/types";
import { applyZinqTheme, isThemeDark, resolveActiveTheme, type ThemeId } from "@/lib/themes";
import { clearOfflineMail } from "@/lib/offline/offline-mail";
import { AuthView } from "@/components/AuthView";
import {
  AntigravityIcon,
  ClaudeIcon,
  CursorIcon,
  GeminiIcon,
  GooseIcon,
  LmStudioIcon,
  OpenAiIcon,
  VsCodeIcon,
} from "@/components/settings/McpClientIcons";

interface ClientInfo {
  client_id: string;
  client_name: string;
  redirect_uri: string;
  scopes: Array<{ id: string; label: string }>;
}

const SCOPE_ICONS: Record<string, LucideIcon> = {
  "mail:read": Mail,
  "mail:send": Send,
  "contacts:read": Users,
  "calendar:write": CalendarPlus,
};

/** Known AI apps get their real logo; anything else gets a plain initial. */
function ClientLogo({ name }: { name: string }) {
  const n = name.toLowerCase();
  const cls = "w-6 h-6";
  if (n.includes("claude")) return <ClaudeIcon className={cls} />;
  if (n.includes("chatgpt") || n.includes("openai")) return <OpenAiIcon className={cls} />;
  if (n.includes("cursor")) return <CursorIcon className={cls} />;
  if (n.includes("vs code") || n.includes("vscode") || n.includes("visual studio")) return <VsCodeIcon className={cls} />;
  if (n.includes("gemini")) return <GeminiIcon className={cls} />;
  if (n.includes("antigravity")) return <AntigravityIcon className={cls} />;
  if (n.includes("goose")) return <GooseIcon className={cls} />;
  if (n.includes("lm studio") || n.includes("lmstudio")) return <LmStudioIcon className={cls} />;
  return <span className="text-base font-semibold">{name.charAt(0).toUpperCase()}</span>;
}

/** Where the user is sent back to, shown so they can spot a look-alike app. */
function returnTarget(redirectUri: string): string {
  try {
    const url = new URL(redirectUri);
    if (url.protocol === "http:" || url.protocol === "https:") return url.host;
    return url.protocol.replace(/:$/, "") + " app";
  } catch {
    return "";
  }
}

function Shell({ themeId, children }: { themeId: ThemeId; children: React.ReactNode }) {
  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }}
      className="min-h-screen flex flex-col items-center justify-center px-4 py-10"
    >
      <div className="w-full max-w-[440px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={isThemeDark(themeId) ? "/zinq-logo-dark.svg" : "/zinq-logo.svg"}
          alt="Zinq Mail"
          className="h-6 w-auto mb-6"
        />
        <div
          style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
          className="rounded-xl border"
        >
          {children}
        </div>
        <nav className="mt-5 flex gap-5 text-xs text-[var(--env-muted)]">
          <Link href="/privacy" className="hover:underline">Privacy</Link>
          <Link href="/terms" className="hover:underline">Terms</Link>
          <Link href="/docs" className="hover:underline">Help</Link>
        </nav>
      </div>
    </div>
  );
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
  const [submitting, setSubmitting] = useState<"allow" | "deny" | null>(null);
  const [switching, setSwitching] = useState(false);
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
      } else {
        setUser(null);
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
    setSubmitting(decision);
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
        setSubmitError(data.error || "Could not finish connecting. Try again.");
        setSubmitting(null);
        return;
      }
      window.location.href = data.redirectTo;
    } catch {
      setSubmitError("Network error. Check your connection and try again.");
      setSubmitting(null);
    }
  }

  /** Sign out here; the page then shows the sign-in form for another account. */
  async function switchAccount() {
    setSwitching(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      await clearOfflineMail();
    } finally {
      setUser(null);
      setSwitching(false);
    }
  }

  if (loading) {
    return (
      <div
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="min-h-screen flex items-center justify-center text-sm text-[var(--env-muted)]"
      >
        Loading...
      </div>
    );
  }

  if (clientError) {
    return (
      <Shell themeId={themeId}>
        <div className="p-6 sm:p-8">
          <h1 className="text-lg font-semibold">This link can&apos;t be used</h1>
          <p className="mt-2 text-sm text-[var(--env-muted)]">
            The app that sent you here made a request Zinq Mail can&apos;t accept: {clientError}.
            Go back to the app and start connecting again.
          </p>
        </div>
      </Shell>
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

  const appName = clientInfo?.client_name || "This app";
  const target = returnTarget(clientInfo?.redirect_uri || redirectUri);
  const busy = submitting !== null || switching;
  const initial = (user.name || user.email).trim().charAt(0).toUpperCase();

  return (
    <Shell themeId={themeId}>
      <div className="p-6 sm:p-8">
        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="h-11 w-11 rounded-lg border flex items-center justify-center"
        >
          <ClientLogo name={appName} />
        </div>

        <h1 className="mt-5 text-xl font-semibold leading-snug">
          {appName} wants to access your Zinq Mail account
        </h1>

        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="mt-5 flex items-center gap-3 rounded-md border px-3 py-2.5"
        >
          <span
            style={{ backgroundColor: user.avatar_color || "var(--env-muted)" }}
            className="h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-sm font-semibold text-white"
            aria-hidden="true"
          >
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            {user.name && <div className="text-sm font-medium truncate">{user.name}</div>}
            <div className="text-xs text-[var(--env-muted)] truncate">{user.email}</div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void switchAccount()}
            style={{ color: "var(--env-accent-ink)" }}
            className="shrink-0 text-xs font-medium hover:underline disabled:opacity-50"
          >
            {switching ? "Signing out..." : "Switch account"}
          </button>
        </div>

        <p className="mt-6 text-sm font-medium">This will let {appName}:</p>
        <ul
          style={{ borderColor: "var(--env-card-border)" }}
          className="mt-2 divide-y border-y"
        >
          {(clientInfo?.scopes || []).map((s) => {
            const Icon = SCOPE_ICONS[s.id] || Mail;
            return (
              <li
                key={s.id}
                style={{ borderColor: "var(--env-card-border)" }}
                className="flex items-center gap-3 py-3 text-sm"
              >
                <Icon className="w-4 h-4 shrink-0 text-[var(--env-muted)]" strokeWidth={1.75} />
                <span>{s.label}</span>
              </li>
            );
          })}
        </ul>

        <p className="mt-5 text-xs leading-relaxed text-[var(--env-muted)]">
          Only allow apps you trust. {appName} will be able to use your mail as described above
          {target ? <>, and you&apos;ll be sent back to <span className="font-medium text-[var(--env-text)]">{target}</span></> : null}.
          You can remove its access at any time in Settings, under API, MCP &amp; webhooks.
        </p>

        {submitError && (
          <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
            {submitError}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void decide("deny")}
            style={{ borderColor: "var(--env-card-border)" }}
            className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-[var(--env-row-hover)] disabled:opacity-50"
          >
            {submitting === "deny" ? "Cancelling..." : "Cancel"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void decide("allow")}
            className="rounded-md px-5 py-2 text-sm font-semibold bg-[var(--env-accent)] hover:bg-[var(--env-accent-hover)] text-[var(--env-on-accent)] disabled:opacity-50"
          >
            {submitting === "allow" ? "Allowing..." : "Allow"}
          </button>
        </div>
      </div>
    </Shell>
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
