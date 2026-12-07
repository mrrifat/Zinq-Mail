"use client";

import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import Link from "next/link";
import React, { useState } from "react";
import {
  Mail,
  ArrowRight,
  Sparkles,
  Inbox,
  Send,
  Star,
  Globe,
  ShieldCheck,
  Search,
  CheckCircle2,
  X,
  Paperclip,
  Plus,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import type { ThemeId } from "@/lib/themes";
import { ThemePicker } from "./ThemePicker";
import { PasskeySignInButton, TwoFactorSetupPanel } from "./LoginSecuritySteps";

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
  const [authModal, setAuthModal] = useState<"login" | "register" | null>(null);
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
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Demo unavailable");
        return;
      }
      onSuccess();
    } catch {
      setError("Failed to launch demo");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{ backgroundColor: "var(--env-hero-bg)" }}
      className="min-h-screen flex flex-col text-white relative overflow-x-hidden transition-colors duration-300"
    >
      {/* Subtle radial glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 75% 50% at 50% 0%, var(--env-hero-glow), transparent 70%)",
        }}
      />

      {/* Top Navigation */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src="/zinq-logo-dark.svg"
            alt="Zinq Mail"
            className="h-8 w-auto"
          />
        </div>

        <nav className="hidden md:flex items-center gap-7 text-sm text-white/75 font-medium">
          <a href="#preview" className="hover:text-white transition">
            Workspace
          </a>
          <Link href="/pricing" className="hover:text-white transition">
            Pricing
          </Link>
          <Link href="/compare" className="hover:text-white transition">
            Compare
          </Link>
          <Link href="/docs" className="hover:text-white transition">
            Docs
          </Link>
          {FREE_MAIL_ENABLED && (
            <Link href="/free" className="text-[#E8693A] hover:brightness-110 transition">
              Free @zinqmail.app
            </Link>
          )}
          {demoEnabled && (
            <button
              type="button"
              onClick={handleDemo}
              className="hover:text-white transition cursor-pointer"
            >
              Live Demo
            </button>
          )}
        </nav>

        <div className="flex items-center gap-3">
          <ThemePicker
            currentTheme={themeId}
            onSelectTheme={onSelectTheme}
            variant="dark"
          />

          <button
            type="button"
            onClick={() => {
              setError("");
              setAuthModal("login");
            }}
            className="text-sm font-medium text-white/85 hover:text-white px-3 py-1.5 transition cursor-pointer"
          >
            Sign In
          </button>

          <button
            type="button"
            onClick={() => {
              setError("");
              setAuthModal(allowSignup ? "register" : "login");
            }}
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="pl-4 pr-1.5 py-1.5 rounded-full hover:brightness-95 text-sm font-semibold flex items-center gap-2.5 shadow-lg transition cursor-pointer"
          >
            <span>{hasUsers ? "Get Started" : "Create Admin"}</span>
            <span className="h-7 w-7 rounded-full bg-[#11151B] text-[#E8693A] flex items-center justify-center">
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </button>
        </div>
      </header>

      {/* Centered Hero */}
      <section className="relative z-10 w-full max-w-4xl mx-auto px-6 pt-10 pb-10 text-center space-y-5">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-medium text-white/80 backdrop-blur-xs">
          <Sparkles className="h-3.5 w-3.5 text-copper-400" />
          Open Source · AGPL-3.0
        </div>

        <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight text-white leading-[1.1]">
          Email hosting on your own domain.
        </h1>

        <p className="text-base sm:text-lg text-white/70 max-w-2xl mx-auto leading-relaxed">
          Your own mail server and webmail in one Docker setup, on SQLite or
          PostgreSQL. Generate DKIM keys, check your DNS records and manage
          every mailbox from one place.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {demoEnabled && (
            <button
              type="button"
              onClick={handleDemo}
              disabled={loading}
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="pl-5 pr-2 py-2 rounded-full hover:brightness-95 disabled:opacity-60 text-sm font-semibold flex items-center gap-3 shadow-xl transition cursor-pointer"
            >
              <span>{loading ? "Launching..." : "Launch 1-Click Demo Inbox"}</span>
              <span className="h-7 w-7 rounded-full bg-[#11151B] text-[#E8693A] flex items-center justify-center">
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </button>
          )}

          {allowSignup && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setAuthModal("register");
              }}
              className="px-5 py-2.5 rounded-full border border-white/20 bg-white/5 hover:bg-white/10 text-sm font-medium text-white transition cursor-pointer"
            >
              Create Mailbox
            </button>
          )}
        </div>
      </section>

      {/* Floating Product Preview Frame */}
      <section
        id="preview"
        className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 pb-16"
      >
        <div className="rounded-3xl overflow-hidden shadow-2xl shadow-black/50 border border-white/15 bg-[var(--env-card-bg)] text-slate-900 dark:text-zinc-100 grid md:grid-cols-12 min-h-[430px]">
          {/* Obsidian Left Sidebar */}
          <div
            style={{ backgroundColor: "var(--env-sidebar-bg)" }}
            className="md:col-span-3 text-zinc-400 p-4 flex flex-col justify-between transition-colors duration-300"
          >
            <div>
              <div className="flex items-center gap-2.5 px-2 py-2 mb-5">
                <img
                  src="/zinq-logo-dark.svg"
                  alt="Zinq Mail"
                  className="h-6 w-auto"
                />
              </div>

              <div className="space-y-1 text-xs">
                <div className="px-3 py-2 rounded-xl bg-white/10 text-white font-medium flex items-center gap-2.5">
                  <Inbox className="h-3.5 w-3.5 text-copper-400" />
                  Overview
                </div>
                <div className="px-3 py-2 rounded-xl flex items-center justify-between hover:bg-white/5">
                  <span className="flex items-center gap-2.5">
                    <Mail className="h-3.5 w-3.5" />
                    Inbox
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full bg-copper-500 text-[#11151B] text-[10px] font-bold">
                    3
                  </span>
                </div>
                <div className="px-3 py-2 rounded-xl flex items-center gap-2.5">
                  <Star className="h-3.5 w-3.5" />
                  Starred
                </div>
                <div className="px-3 py-2 rounded-xl flex items-center gap-2.5">
                  <Send className="h-3.5 w-3.5" />
                  Sent
                </div>
                <div className="px-3 py-2 rounded-xl flex items-center gap-2.5">
                  <Globe className="h-3.5 w-3.5" />
                  Domains
                </div>

                <div className="pt-3 pl-3 space-y-2 border-l border-zinc-800 ml-3 mt-2">
                  <div className="text-[11px] text-zinc-300">Work</div>
                  <div className="flex items-center gap-2 text-[11px] text-white font-medium">
                    <span className="h-4 w-4 rounded-full bg-white text-black flex items-center justify-center">
                      <Plus className="h-2.5 w-2.5" />
                    </span>
                    Create Label
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom theme pill */}
            <div className="mt-6 text-[11px] text-zinc-500 px-2">
              Theme: <span className="text-zinc-300 capitalize">{themeId}</span>
            </div>
          </div>

          {/* Crisp Workspace Canvas */}
          <div
            style={{ backgroundColor: "var(--env-canvas-bg)" }}
            className="md:col-span-9 p-5 sm:p-6 flex flex-col gap-5 transition-colors duration-300"
          >
            {/* Top Search & Profile */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200/80 text-xs text-slate-400 w-64">
                <Search className="h-3.5 w-3.5" />
                Search mail...
              </div>
              <div className="flex items-center gap-2">
                <div className="px-3 py-1.5 rounded-xl bg-white border border-slate-200/80 text-xs font-semibold text-slate-700 flex items-center gap-2">
                  <span className="h-5 w-5 rounded-md bg-copper-500 text-[#11151B] flex items-center justify-center text-[10px]">
                    A
                  </span>
                  Alex Rivera
                </div>
              </div>
            </div>

            <div className="text-xl font-bold text-slate-900">
              Welcome back, <span className="font-semibold">Alex!</span>
            </div>

            {/* Bento Grid Preview */}
            <div className="grid sm:grid-cols-12 gap-4">
              {/* Priority Inbox Card */}
              <div className="sm:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Priority Inbox
                  </span>
                  <span className="text-[11px] text-copper-700 font-medium">
                    All Inbox
                  </span>
                </div>
                <div className="space-y-2.5">
                  {[
                    {
                      init: "E",
                      color: "bg-emerald-100 text-emerald-700",
                      from: "hello@zinqmail.com",
                      sub: "Welcome to Zinq Mail: your mailbox is ready",
                    },
                    {
                      init: "S",
                      color: "bg-copper-100 text-copper-700",
                      from: "team@yourcompany.com",
                      sub: "Q3 plan: notes from today's meeting",
                    },
                    {
                      init: "G",
                      color: "bg-amber-100 text-amber-700",
                      from: "billing@zinqmail.com",
                      sub: "Your receipt for Zinq Mail Team",
                    },
                  ].map((item) => (
                    <div
                      key={item.from}
                      className="flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 transition"
                    >
                      <div
                        className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${item.color}`}
                      >
                        {item.init}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 truncate">
                          {item.from}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {item.sub}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Domain & Delivery Health Card */}
              <div
                id="features"
                className="sm:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3"
              >
                <div className="text-xs font-bold text-slate-800">
                  Mail &amp; DNS Overview
                </div>
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3 p-2 rounded-xl bg-slate-50">
                    <div className="h-8 w-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        RSA-2048 DKIM
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Auto-signed outbound
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 p-2 rounded-xl bg-slate-50">
                    <div className="h-8 w-8 rounded-lg bg-copper-100 text-copper-700 flex items-center justify-center">
                      <Globe className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        Custom Domains
                      </div>
                      <div className="text-[11px] text-slate-400">
                        MX, SPF &amp; DMARC check
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 p-2 rounded-xl bg-slate-50">
                    <div className="h-8 w-8 rounded-lg bg-amber-100 text-amber-600 flex items-center justify-center">
                      <Paperclip className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        Built-in SMTP
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Direct MX or relay
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer Attribution */}
      <footer className="relative z-10 w-full max-w-5xl mx-auto px-6 pb-8 text-center text-xs text-white/50">
        Built by{" "}
        <a
          href="https://github.com/mrrifat"
          target="_blank"
          rel="noopener noreferrer"
          className="text-white/80 hover:text-white underline underline-offset-2"
        >
          Md Rokonuzzaman Rifat
        </a>{" "}
        ·{" "}
        <a
          href="https://github.com/mrrifat/Zinq-Mail"
          target="_blank"
          rel="noopener noreferrer"
          className="text-white/80 hover:text-white underline underline-offset-2"
        >
          GitHub
        </a>
      </footer>

      {/* Auth Modal */}
      {authModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 text-slate-900 dark:text-white border border-slate-200 dark:border-zinc-800 shadow-2xl p-6 relative">
            <button
              type="button"
              onClick={() => setAuthModal(null)}
              className="absolute right-4 top-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 mb-5">
              <div className="h-8 w-8 rounded-xl bg-copper-500 flex items-center justify-center text-[#11151B]">
                <Mail className="h-4 w-4" />
              </div>
              <span className="font-bold text-lg">Zinq Mail</span>
            </div>

            <div className="flex rounded-xl bg-slate-100 dark:bg-zinc-800 p-1 mb-5">
              <button
                type="button"
                onClick={() => {
                  setAuthModal("login");
                  setError("");
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition ${
                  authModal === "login"
                    ? "bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-500 dark:text-zinc-400"
                }`}
              >
                Sign In
              </button>
              {allowSignup && (
                <button
                  type="button"
                  onClick={() => {
                    setAuthModal("register");
                    setError("");
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition ${
                    authModal === "register"
                      ? "bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 dark:text-zinc-400"
                  }`}
                >
                  Create Mailbox
                </button>
              )}
            </div>

            {error && (
              <div className="mb-4 px-3 py-2 rounded-xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
                {error}
              </div>
            )}

            {authModal === "login" && setupToken ? (
              <TwoFactorSetupPanel
                setupToken={setupToken}
                onSuccess={onSuccess}
                onCancel={() => setSetupToken("")}
              />
            ) : authModal === "login" ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    Email address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={`alex@${domains[0]?.name || "zinq.local"}`}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-copper-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-copper-500"
                  />
                </div>
                {requires2fa && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                      Authenticator 2FA Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-copper-500"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl btn-zinq-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? "Signing in..." : "Sign In"}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <PasskeySignInButton onSuccess={onSuccess} onError={setError} />
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    Full name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-copper-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    Mailbox address
                  </label>
                  <div className="flex rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 overflow-hidden focus-within:ring-2 focus-within:ring-copper-500">
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="alex"
                      className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-sm focus:outline-none"
                    />
                    <span className="flex items-center px-1 text-slate-400 text-sm">
                      @
                    </span>
                    <select
                      value={domainId || domains[0]?.id || ""}
                      onChange={(e) => setDomainId(e.target.value)}
                      className="px-2.5 py-2.5 bg-slate-100 dark:bg-zinc-900 text-xs font-medium border-l border-slate-200 dark:border-zinc-700 focus:outline-none"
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
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-copper-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl btn-zinq-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? "Creating..." : "Create Mailbox"}
                  <CheckCircle2 className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
