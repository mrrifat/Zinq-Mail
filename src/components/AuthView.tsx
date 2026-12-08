"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Mail,
  Sparkles,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import { ZINQ_THEMES, type ThemeId } from "@/lib/themes";
import { ThemePicker } from "./ThemePicker";
import { PasskeySignInButton, TwoFactorSetupPanel } from "./LoginSecuritySteps";
import { PasswordInputWithGenerator } from "./PasswordInputWithGenerator";
import Link from "next/link";

interface AuthViewProps {
  domains: DomainSummary[];
  hasUsers: boolean;
  allowSignup: boolean;
  demoEnabled?: boolean;
  themeId: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  onSuccess: () => void;
}

export function AuthView({
  domains,
  hasUsers,
  allowSignup,
  demoEnabled = false,
  themeId,
  onSelectTheme,
  onSuccess,
}: AuthViewProps) {
  const [mode, setMode] = useState<"login" | "register">(
    hasUsers ? "login" : allowSignup ? "register" : "login"
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [requires2fa, setRequires2fa] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [domainId, setDomainId] = useState(domains[0]?.id || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isDarkTheme =
    ZINQ_THEMES.find((t) => t.id === themeId)?.isDark ?? false;

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          ...(requires2fa && totpCode ? { totpCode } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requires2fa) setRequires2fa(true);
        if (data.requires2faSetup && data.setupToken) {
          setSetupToken(data.setupToken);
          return;
        }
        setError(data.error || "Sign in failed");
        return;
      }
      onSuccess();
    } catch {
      setError("Network error while signing in");
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          username,
          domainId: domainId || domains[0]?.id,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Registration failed");
        return;
      }
      onSuccess();
    } catch {
      setError("Network error while creating mailbox");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/demo", { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Could not launch demo inbox");
        return;
      }
      onSuccess();
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex flex-col text-[#11151B] dark:text-[#EEF1EA]"
    >
      {/* Minimal Webmail Header */}
      <header className="w-full max-w-5xl mx-auto px-5 py-4 flex items-center justify-between">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={isDarkTheme ? "/zinq-logo-dark.svg" : "/zinq-logo.svg"}
          alt="Zinq Mail"
          className="h-7 w-auto"
        />
        <ThemePicker
          currentTheme={themeId}
          onSelectTheme={onSelectTheme}
          variant={isDarkTheme ? "dark" : "light"}
        />
      </header>

      {/* Centered Webmail Sign-In Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div
          style={{
            backgroundColor: "var(--env-card-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="w-full max-w-md rounded-2xl border shadow-xl p-6 sm:p-7"
        >
          <div className="flex items-center gap-2.5 mb-5">
            <span
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0"
            >
              <Mail className="h-4.5 w-4.5" />
            </span>
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[-0.01em]">
                {hasUsers ? "Sign in to Webmail" : "Create Admin Mailbox"}
              </h1>
              <p className="text-xs text-[var(--env-muted)]">
                Access your Zinq Mail inbox
              </p>
            </div>
          </div>

          {allowSignup && (
            <div
              style={{
                backgroundColor: "var(--env-row-hover)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex rounded-xl border p-1 mb-5 gap-1"
            >
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
                style={
                  mode === "login"
                    ? { backgroundColor: "var(--env-card-bg)" }
                    : undefined
                }
                className={`flex-1 py-1.5 text-xs rounded-lg transition cursor-pointer ${
                  mode === "login"
                    ? "font-semibold shadow-2xs"
                    : "text-[var(--env-muted)] hover:text-current font-medium"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError("");
                }}
                style={
                  mode === "register"
                    ? { backgroundColor: "var(--env-card-bg)" }
                    : undefined
                }
                className={`flex-1 py-1.5 text-xs rounded-lg transition cursor-pointer ${
                  mode === "register"
                    ? "font-semibold shadow-2xs"
                    : "text-[var(--env-muted)] hover:text-current font-medium"
                }`}
              >
                Create Mailbox
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {mode === "login" && setupToken ? (
            <TwoFactorSetupPanel
              setupToken={setupToken}
              onSuccess={onSuccess}
              onCancel={() => setSetupToken("")}
            />
          ) : mode === "login" ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Email address
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={`alex@${domains[0]?.name || "zinqmail.com"}`}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-[var(--env-muted)]">
                    Password
                  </label>
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-[var(--env-accent-ink)] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              {requires2fa && (
                <div>
                  <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                    Authenticator or Backup Recovery Code
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={16}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456 or ABCD-EFGH"
                    style={{ borderColor: "var(--env-card-border)" }}
                    className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl btn-zinq-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {loading ? "Signing in…" : "Sign In"}
                <ArrowRight className="h-4 w-4" />
              </button>
              <PasskeySignInButton onSuccess={onSuccess} onError={setError} />
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Full name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Mailbox address
                </label>
                <div
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="flex rounded-xl border bg-transparent overflow-hidden focus-within:ring-2 focus-within:ring-[var(--env-accent)]/70"
                >
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="alex"
                    className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-sm focus:outline-none"
                  />
                  <span className="flex items-center px-1 text-[var(--env-muted)] text-sm">
                    @
                  </span>
                  <select
                    value={domainId || domains[0]?.id || ""}
                    onChange={(e) => setDomainId(e.target.value)}
                    style={{
                      backgroundColor: "var(--env-row-hover)",
                      borderColor: "var(--env-card-border)",
                    }}
                    className="px-2.5 py-2.5 text-xs font-medium border-l focus:outline-none"
                  >
                    {domains.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Password
                </label>
                <PasswordInputWithGenerator
                  value={password}
                  onChange={setPassword}
                  minLength={6}
                  placeholder="At least 6 characters"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl btn-zinq-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {loading ? "Creating…" : "Create Mailbox"}
                <CheckCircle2 className="h-4 w-4" />
              </button>
            </form>
          )}

          {demoEnabled && (
            <div className="mt-4 pt-4 border-t border-[var(--env-card-border)]">
              <button
                type="button"
                onClick={handleDemo}
                disabled={loading}
                style={{ borderColor: "var(--env-card-border)" }}
                className="w-full h-9 rounded-xl border text-xs font-medium hover:bg-[var(--env-row-hover)] flex items-center justify-center gap-1.5 cursor-pointer zinq-press"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--env-accent-ink)]" />
                Launch Demo Inbox
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
