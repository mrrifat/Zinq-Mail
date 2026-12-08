"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { applyZinqTheme, resolveActiveTheme, ZINQ_THEMES } from "@/lib/themes";
import { PasswordInputWithGenerator } from "@/components/PasswordInputWithGenerator";

function ForgotPasswordInner() {
  const params = useSearchParams();
  const token = params.get("token") || "";

  const [method, setMethod] = useState<"email" | "phrase">(token ? "email" : "email");
  const [email, setEmail] = useState("");
  const [phrase, setPhrase] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const active = resolveActiveTheme();
    applyZinqTheme(active);
    const t = setTimeout(() => {
      setIsDark(ZINQ_THEMES.find((x) => x.id === active)?.isDark ?? false);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function handleEmailRequest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setDoneMsg("");
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "email", email }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || "Request failed");
      setDoneMsg(data.message);
    } finally {
      setLoading(false);
    }
  }

  async function handlePhraseReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setDoneMsg("");
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "phrase", email, phrase, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || "Reset failed");
      setDoneMsg(data.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleTokenReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setDoneMsg("");
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "token", token, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || "Reset failed");
      setDoneMsg(data.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex flex-col text-[#11151B] dark:text-[#EEF1EA]"
    >
      <header className="w-full max-w-5xl mx-auto px-5 py-4 flex items-center justify-between">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={isDark ? "/zinq-logo-dark.svg" : "/zinq-logo.svg"}
          alt="Zinq Mail"
          className="h-7 w-auto"
        />
        <Link
          href="/"
          style={{ borderColor: "var(--env-card-border)" }}
          className="h-8 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div
          style={{
            backgroundColor: "var(--env-card-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="w-full max-w-md rounded-2xl border shadow-xl p-6 sm:p-7 space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <span
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0"
            >
              <KeyRound className="h-4.5 w-4.5" />
            </span>
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-lg font-semibold">
                {token ? "Set a new password" : "Recover your account"}
              </h1>
              <p className="text-xs text-[var(--env-muted)]">
                {token
                  ? "Choose a strong new password for your mailbox"
                  : "Reset via your recovery email or 12-word recovery phrase"}
              </p>
            </div>
          </div>

          {!token && (
            <div
              style={{
                backgroundColor: "var(--env-row-hover)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex rounded-xl border p-1 gap-1"
            >
              <button
                type="button"
                onClick={() => {
                  setMethod("email");
                  setError("");
                  setDoneMsg("");
                }}
                style={method === "email" ? { backgroundColor: "var(--env-card-bg)" } : undefined}
                className={`flex-1 py-1.5 text-xs rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  method === "email" ? "font-semibold shadow-2xs" : "text-[var(--env-muted)]"
                }`}
              >
                <Mail className="h-3.5 w-3.5" />
                Recovery Email
              </button>
              <button
                type="button"
                onClick={() => {
                  setMethod("phrase");
                  setError("");
                  setDoneMsg("");
                }}
                style={method === "phrase" ? { backgroundColor: "var(--env-card-bg)" } : undefined}
                className={`flex-1 py-1.5 text-xs rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  method === "phrase" ? "font-semibold shadow-2xs" : "text-[var(--env-muted)]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Recovery Phrase
              </button>
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {doneMsg ? (
            <div className="space-y-4">
              <div className="px-4 py-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{doneMsg}</span>
              </div>
              <Link
                href="/"
                className="w-full h-10 rounded-xl btn-zinq-primary text-sm font-semibold flex items-center justify-center"
              >
                Return to Sign In
              </Link>
            </div>
          ) : token ? (
            <form onSubmit={handleTokenReset} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  New password
                </label>
                <PasswordInputWithGenerator
                  value={newPassword}
                  onChange={setNewPassword}
                  minLength={8}
                  placeholder="Min 8 characters"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl btn-zinq-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {loading ? "Updating…" : "Reset Password"}
              </button>
            </form>
          ) : method === "email" ? (
            <form onSubmit={handleEmailRequest} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Your Zinq Mail address
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@zinqmail.com"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <p className="text-[11px] text-[var(--env-muted)]">
                We will send a reset link to the recovery email address configured in your Security settings.
              </p>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl btn-zinq-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {loading ? "Sending…" : "Send Reset Link"}
              </button>
            </form>
          ) : (
            <form onSubmit={handlePhraseReset} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Your Zinq Mail address
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@zinqmail.com"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  12-word recovery phrase
                </label>
                <textarea
                  required
                  rows={3}
                  value={phrase}
                  onChange={(e) => setPhrase(e.target.value)}
                  placeholder="word1 word2 word3 ... word12"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-xs font-mono resize-none focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  New password
                </label>
                <PasswordInputWithGenerator
                  value={newPassword}
                  onChange={setNewPassword}
                  minLength={8}
                  placeholder="Min 8 characters"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl btn-zinq-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {loading ? "Resetting…" : "Reset Password with Phrase"}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ForgotPasswordInner />
    </Suspense>
  );
}
