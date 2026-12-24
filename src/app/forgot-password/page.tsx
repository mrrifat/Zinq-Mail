"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import { applyZinqTheme, isThemeDark, resolveActiveTheme } from "@/lib/themes";
import { PasswordInputWithGenerator } from "@/components/PasswordInputWithGenerator";

function ForgotPasswordInner() {
  const params = useSearchParams();
  const token = params.get("token") || "";

  const [method, setMethod] = useState<"email" | "phrase" | "address">("email");
  const [email, setEmail] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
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
      setIsDark(isThemeDark(active));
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

  async function handleAddressRequest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setDoneMsg("");
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "address", email: recoveryEmail }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || "Request failed");
      setDoneMsg(data.message);
    } catch {
      setError("Couldn't reach Zinq Mail. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function switchMethod(next: "email" | "phrase" | "address") {
    setMethod(next);
    setError("");
    setDoneMsg("");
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

  const forgotAddressLink = (
    <button
      type="button"
      onClick={() => switchMethod("address")}
      className="text-xs font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
    >
      Forgot your address?
    </button>
  );

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }}
      className="min-h-screen flex flex-col"
    >
      <header className="w-full max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={isDark ? "/zinq-logo-dark.svg" : "/zinq-logo.svg"}
          alt="Zinq Mail"
          className="h-6 w-auto"
        />
        <Link
          href="/"
          style={{ borderColor: "var(--env-card-border)" }}
          className="h-8 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to sign in
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div
          style={{
            backgroundColor: "var(--env-card-bg)",
            boxShadow: "var(--sl-shadow-soft)",
          }}
          className="w-full max-w-[400px] rounded-3xl p-7 sm:p-8 space-y-5"
        >
          <div>
            <h1 className="text-xl font-semibold tracking-[-0.015em]">
              {token ? "Set a new password" : method === "address" ? "Find your address" : "Recover your account"}
            </h1>
            <p className="mt-1 text-[13px] text-[var(--env-muted)]">
              {token
                ? "Choose a strong new password for your mailbox."
                : method === "address"
                ? "We'll email you a list of the Zinq Mail accounts that use your recovery email."
                : "Reset via your recovery email or 12-word recovery phrase."}
            </p>
          </div>

          {!token && method !== "address" && (
            <div
              style={{
                backgroundColor: "var(--env-row-hover)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex rounded-full border p-1 gap-1"
            >
              <button
                type="button"
                onClick={() => switchMethod("email")}
                style={method === "email" ? { backgroundColor: "var(--env-card-bg)" } : undefined}
                className={`flex-1 py-1.5 text-xs rounded-full inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  method === "email" ? "font-semibold shadow-2xs" : "text-[var(--env-muted)]"
                }`}
              >
                <Mail className="h-3.5 w-3.5" />
                Recovery Email
              </button>
              <button
                type="button"
                onClick={() => switchMethod("phrase")}
                style={method === "phrase" ? { backgroundColor: "var(--env-card-bg)" } : undefined}
                className={`flex-1 py-1.5 text-xs rounded-full inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  method === "phrase" ? "font-semibold shadow-2xs" : "text-[var(--env-muted)]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Recovery Phrase
              </button>
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {doneMsg ? (
            <div className="space-y-4">
              <div className="px-4 py-3 rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{doneMsg}</span>
              </div>
              <Link
                href="/"
                className="w-full h-10 rounded-full sl-btn-primary text-sm font-semibold flex items-center justify-center"
              >
                Return to Sign In
              </Link>
            </div>
          ) : token ? (
            <form onSubmit={handleTokenReset} data-form-type="change_password" className="space-y-4">
              <div>
                <label htmlFor="reset-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  New password
                </label>
                <PasswordInputWithGenerator
                  id="reset-password"
                  name="new-password"
                  value={newPassword}
                  onChange={setNewPassword}
                  minLength={8}
                  placeholder="Min 8 characters"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-full sl-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {loading ? "Updating…" : "Reset Password"}
              </button>
            </form>
          ) : method === "address" ? (
            <form onSubmit={handleAddressRequest} data-form-type="other" className="space-y-4">
              <div>
                <label htmlFor="recovery-email" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Your recovery email
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  id="recovery-email"
                  name="email"
                  autoComplete="email"
                  data-form-type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="you@example.com"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-full sl-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {loading ? "Sending…" : "Email my addresses"}
              </button>
              <button
                type="button"
                onClick={() => switchMethod("email")}
                className="w-full text-xs font-medium text-[var(--env-muted)] hover:underline cursor-pointer"
              >
                Back to password reset
              </button>
            </form>
          ) : method === "email" ? (
            <form onSubmit={handleEmailRequest} data-form-type="forgot_password" className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-3 mb-1">
                  <label htmlFor="reset-email" className="text-xs font-medium text-[var(--env-muted)]">
                    Your Zinq Mail address
                  </label>
                  {forgotAddressLink}
                </div>
                <input
                  type="email"
                  required
                  autoFocus
                  id="reset-email"
                  name="username"
                  autoComplete="username"
                  data-form-type="username"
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
                className="w-full h-10 rounded-full sl-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {loading ? "Sending…" : "Send Reset Link"}
              </button>
            </form>
          ) : (
            <form onSubmit={handlePhraseReset} data-form-type="change_password" className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-3 mb-1">
                  <label htmlFor="reset-email" className="text-xs font-medium text-[var(--env-muted)]">
                    Your Zinq Mail address
                  </label>
                  {forgotAddressLink}
                </div>
                <input
                  type="email"
                  required
                  autoFocus
                  id="reset-email"
                  name="username"
                  autoComplete="username"
                  data-form-type="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@zinqmail.com"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <div>
                <label htmlFor="reset-phrase" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  12-word recovery phrase
                </label>
                <textarea
                  required
                  rows={3}
                  id="reset-phrase"
                  name="phrase"
                  autoComplete="off"
                  data-form-type="other"
                  value={phrase}
                  onChange={(e) => setPhrase(e.target.value)}
                  placeholder="word1 word2 word3 ... word12"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-transparent text-xs font-mono resize-none focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <div>
                <label htmlFor="reset-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  New password
                </label>
                <PasswordInputWithGenerator
                  id="reset-password"
                  name="new-password"
                  value={newPassword}
                  onChange={setNewPassword}
                  minLength={8}
                  placeholder="Min 8 characters"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-full sl-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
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
