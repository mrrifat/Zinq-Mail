"use client";

import React, { useEffect, useState } from "react";
import { Terminal } from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import { ZinqSelect } from "@/components/ZinqSelect";
import { isThemeDark, type ThemeId } from "@/lib/themes";
import type { CompanyBranding } from "@/lib/company-look";
import { CompanyLogo } from "./CompanyLogo";
import { PasskeySignInButton, TwoFactorSetupPanel } from "./LoginSecuritySteps";
import { AccountNameField } from "./AccountNameField";
import { PasswordInputWithGenerator } from "./PasswordInputWithGenerator";
import Link from "next/link";

const SSO_ERRORS: Record<string, string> = {
  not_set_up: "Company sign-in isn't set up for that email address. Sign in with your password instead.",
  provider: "Your company's login didn't answer as expected. Try again, or ask your administrator to check the setup.",
  expired: "That sign-in took too long or was opened in another browser. Try again.",
  refused: "Your company's login didn't confirm who you are. Try again, or ask your administrator to check the setup.",
  no_mailbox: "Your company confirmed who you are, but there is no active mailbox with that email address here.",
  blocked_ip: "Your organisation doesn't allow sign-ins from this network.",
};

interface AuthViewProps {
  domains: DomainSummary[];
  hasUsers: boolean;
  allowSignup: boolean;
  demoEnabled?: boolean;
  /** Set when the page is open at a company's own address (mail.<their domain>). */
  companyBranding?: CompanyBranding | null;
  passkeysWorkHere?: boolean;
  themeId: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  onSuccess: () => void;
}

export function AuthView({
  domains,
  hasUsers,
  allowSignup,
  demoEnabled = false,
  companyBranding = null,
  passkeysWorkHere = true,
  themeId,
  onSelectTheme: _onSelectTheme,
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
  const [passwordChangeToken, setPasswordChangeToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [domainId, setDomainId] = useState(domains[0]?.id || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deletion, setDeletion] = useState<{ purgeAfter: string; cancelToken: string } | null>(null);
  const [notice, setNotice] = useState("");

  const isDarkTheme = isThemeDark(themeId);
  const registerDomain = (domains.find((d) => d.id === domainId) || domains[0])?.name;
  const registerAddress =
    username.trim() && registerDomain ? `${username.trim()}@${registerDomain}`.toLowerCase() : "";

  // Coming back from a company sign-in that didn't work out.
  useEffect(() => {
    const url = new URL(window.location.href);
    const reason = url.searchParams.get("sso_error");
    if (!reason) return;
    url.searchParams.delete("sso_error");
    window.history.replaceState(null, "", url);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError(SSO_ERRORS[reason] || SSO_ERRORS.provider);
  }, []);

  function companySignIn() {
    const domain = email.trim().split("@")[1];
    if (!domain) {
      setError("Type your work email address first, then choose company account.");
      return;
    }
    window.location.assign(`/api/ee/sso/login?domain=${encodeURIComponent(domain)}`);
  }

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
        if (data.enforceSso) {
          companySignIn();
          return;
        }
        if (data.requires2fa) setRequires2fa(true);
        if (data.requires2faSetup && data.setupToken) {
          setSetupToken(data.setupToken);
          return;
        }
        if (data.requiresPasswordChange && data.flowToken) {
          setPasswordChangeToken(data.flowToken);
          return;
        }
        if (data.deletionScheduled && data.cancelToken) {
          setDeletion({ purgeAfter: data.purgeAfter, cancelToken: data.cancelToken });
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

  async function cancelDeletion() {
    if (!deletion) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/account/delete/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flowToken: deletion.cancelToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not cancel the deletion");
        return;
      }
      setDeletion(null);
      setNotice("Deletion cancelled. Your account is back. Sign in to continue.");
    } catch {
      setError("Network error");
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
      style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }}
      className="min-h-screen flex flex-col"
    >
      {/* Minimal Webmail Header */}
      <header className="w-full max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
        {companyBranding?.logoUrl ? (
          <CompanyLogo branding={companyBranding} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={isDarkTheme ? "/zinq-logo-dark.svg" : "/zinq-logo.svg"}
            alt="Zinq Mail"
            className="h-6 w-auto"
          />
        )}
      </header>

      {/* Centered Webmail Sign-In */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8">
        <div
          style={{
            backgroundColor: "var(--env-card-bg)",
            boxShadow: "var(--sl-shadow-soft)",
          }}
          className="w-full max-w-[400px] rounded-3xl p-7 sm:p-8"
        >
          <div className="mb-6">
            <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">
              {mode === "register" ? "Set up your server" : `Sign in to ${companyBranding?.name || "Zinq Mail"}`}
            </h1>
            <p className="mt-1 text-[13px] text-[var(--env-muted)]">
              {mode === "register"
                ? "Create the first administrator mailbox for this server."
                : "Enter your email and password to open your inbox."}
            </p>
          </div>

          {error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-2xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {notice && !error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          {mode === "login" && deletion ? (
            <div className="space-y-4">
              <p className="text-sm leading-6">
                Your account is scheduled for deletion on{" "}
                <span className="font-medium">
                  {new Date(deletion.purgeAfter).toLocaleDateString(undefined, {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </span>
                . Until then you can keep it.
              </p>
              <button
                type="button"
                onClick={cancelDeletion}
                disabled={loading}
                className="w-full h-9 rounded-full sl-btn-primary text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {loading ? "Cancelling..." : "Cancel deletion"}
              </button>
              <button
                type="button"
                onClick={() => setDeletion(null)}
                className="w-full h-9 rounded-full border border-[var(--env-card-border)] text-sm cursor-pointer"
              >
                Keep the deletion
              </button>
            </div>
          ) : mode === "login" && setupToken ? (
            <TwoFactorSetupPanel
              setupToken={setupToken}
              onSuccess={onSuccess}
              onCancel={() => setSetupToken("")}
            />
          ) : mode === "login" && passwordChangeToken ? (
            <form
              data-form-type="change_password"
              onSubmit={async (e) => {
                e.preventDefault();
                if (newPassword.length < 10) {
                  setError("Password must be at least 10 characters");
                  return;
                }
                if (newPassword !== confirmNewPassword) {
                  setError("Passwords do not match");
                  return;
                }
                setLoading(true);
                setError("");
                try {
                  const res = await fetch("/api/auth/change-password", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ flowToken: passwordChangeToken, newPassword }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setError(data.error || "Could not update password");
                    return;
                  }
                  onSuccess();
                } catch {
                  setError("Network error while updating password");
                } finally {
                  setLoading(false);
                }
              }}
              className="space-y-4"
            >
              <AccountNameField email={email} />
              <div className="text-sm font-semibold text-[var(--env-ink)]">
                Choose a new password
              </div>
              <p className="text-xs text-[var(--env-muted)]">
                Your administrator set a temporary password. Choose your own password (at least 10 characters) to continue.
              </p>
              <div>
                <label htmlFor="login-new-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  New password
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoFocus
                  id="login-new-password"
                  name="new-password"
                  autoComplete="new-password"
                  data-form-type="password,new"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 10 characters"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-input-bg)] text-sm"
                />
              </div>
              <div>
                <label htmlFor="login-confirm-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Confirm new password
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  id="login-confirm-password"
                  name="confirm-password"
                  autoComplete="new-password"
                  data-form-type="password,confirmation"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Repeat password"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-input-bg)] text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[var(--env-accent)] hover:bg-[var(--env-accent-hover)] text-[var(--env-on-accent)] text-sm font-medium transition disabled:opacity-50 cursor-pointer"
              >
                {loading ? "Saving..." : "Set password and sign in"}
              </button>
            </form>
          ) : mode === "login" ? (
            <form onSubmit={handleLogin} data-form-type="login" className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Email address
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  id="login-email"
                  name="username"
                  autoComplete="username"
                  data-form-type="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={`name@${domains[0]?.name || "yourcompany.com"}`}
                  className="w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-transparent text-sm transition zinq-input-focus"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  id="login-password"
                  name="password"
                  autoComplete="current-password"
                  data-form-type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-transparent text-sm transition zinq-input-focus"
                />
                <div className="mt-1.5 flex justify-end">
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-[var(--env-accent-ink)] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
              </div>
              {requires2fa && (
                <div>
                  <label htmlFor="login-code" className="block text-xs font-medium text-[var(--env-muted)] mb-1.5">
                    Authenticator or backup code
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={16}
                    id="login-code"
                    name="code"
                    autoComplete="one-time-code"
                    data-form-type="otp,code"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456 or ABCD-EFGH"
                    style={{ borderColor: "var(--env-card-border)" }}
                    className="w-full h-10 px-3 rounded-xl border bg-transparent text-sm font-mono tracking-widest transition focus:outline-none focus:border-[var(--env-accent)] focus:ring-2 focus:ring-[var(--env-accent)]/20"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full h-9 rounded-full sl-btn-primary text-sm font-medium flex items-center justify-center cursor-pointer"
              >
                {loading ? "Signing in..." : "Sign in"}
              </button>
              {passkeysWorkHere && <PasskeySignInButton onSuccess={onSuccess} onError={setError} />}
              <button
                type="button"
                onClick={companySignIn}
                className="w-full text-center text-xs font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
              >
                Sign in with company account (SSO)
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} data-form-type="register" className="space-y-4">
              <AccountNameField email={registerAddress} />
              <div>
                <label htmlFor="register-name" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Full name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  id="register-name"
                  name="name"
                  autoComplete="name"
                  data-form-type="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full h-9 px-3 rounded-xl border bg-transparent text-sm focus:outline-none focus:border-[var(--env-accent)] focus:ring-2 focus:ring-[var(--env-accent)]/20"
                />
              </div>
              <div>
                <label htmlFor="register-username" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Mailbox address
                </label>
                <div
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="flex rounded-lg border bg-transparent overflow-hidden focus-within:ring-2 focus-within:ring-[var(--env-accent)]/20"
                >
                  <input
                    type="text"
                    required
                    id="register-username"
                    name="new-address"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    data-form-type="email,local_part"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="you"
                    className="flex-1 min-w-0 h-9 px-3 bg-transparent text-sm focus:outline-none"
                  />
                  <span className="flex items-center px-1 text-[var(--env-muted)] text-sm">
                    @
                  </span>
                  <ZinqSelect
                    aria-label="Domain"
                    size="sm"
                    align="right"
                    className="min-w-[140px]"
                    value={domainId || domains[0]?.id || ""}
                    onChange={setDomainId}
                    options={domains.map((d) => ({
                      value: d.id,
                      label: d.name,
                    }))}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="register-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">
                  Password
                </label>
                <PasswordInputWithGenerator
                  id="register-password"
                  value={password}
                  onChange={setPassword}
                  minLength={6}
                  placeholder="At least 6 characters"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-9 rounded-full sl-btn-primary text-sm font-medium flex items-center justify-center cursor-pointer"
              >
                {loading ? "Creating..." : "Create mailbox"}
              </button>
              <p className="text-center text-xs text-[var(--env-muted)]">
                Already set up?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError("");
                  }}
                  className="font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                >
                  Sign in
                </button>
              </p>
            </form>
          )}

          {demoEnabled && (
            <div className="mt-4 pt-4 border-t border-[var(--env-card-border)]">
              <button
                type="button"
                onClick={handleDemo}
                disabled={loading}
                style={{ borderColor: "var(--env-card-border)" }}
                className="w-full h-9 rounded-full border text-xs font-medium hover:bg-[var(--env-row-hover)] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Terminal className="h-3.5 w-3.5 text-[var(--env-muted)]" />
                Open demo inbox
              </button>
            </div>
          )}
        </div>
        {mode === "login" && !companyBranding && (
          <p className="mt-4 text-xs text-[var(--env-muted)]">
            New to Zinq?{" "}
            <Link href="/signup" className="font-medium text-[var(--env-accent-ink)] hover:underline">
              Start a free trial
            </Link>
          </p>
        )}
        <footer className="mt-6 flex items-center gap-4 text-xs text-[var(--env-muted)]">
          <Link href="/privacy" className="hover:underline">Privacy</Link>
          <span aria-hidden className="opacity-40">/</span>
          <Link href="/terms" className="hover:underline">Terms</Link>
          <span aria-hidden className="opacity-40">/</span>
          <Link href="/security" className="hover:underline">Security</Link>
        </footer>
      </main>
    </div>
  );
}
