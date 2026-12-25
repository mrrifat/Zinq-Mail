"use client";

import { useTranslations } from "next-intl";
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

const SSO_ERROR_KEYS: Record<string, string> = {
  not_set_up: "ssoErrorNotSetUp",
  provider: "ssoErrorProvider",
  expired: "ssoErrorExpired",
  refused: "ssoErrorRefused",
  no_mailbox: "ssoErrorNoMailbox",
  blocked_ip: "ssoErrorBlockedIp",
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
  const t = useTranslations("auth");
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
    setError(t(SSO_ERROR_KEYS[reason] || SSO_ERROR_KEYS.provider));
  }, [t]);

  function companySignIn() {
    const domain = email.trim().split("@")[1];
    if (!domain) {
      setError(t("typeYourWorkEmailAddress"));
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
        setError(data.error || t("signInFailed"));
        return;
      }
      onSuccess();
    } catch {
      setError(t("networkErrorWhileSigningIn"));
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
        setError(data.error || t("couldNotCancelTheDeletion"));
        return;
      }
      setDeletion(null);
      setNotice(t("deletionCancelledYourAccountIs"));
    } catch {
      setError(t("networkError"));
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
        setError(data.error || t("registrationFailed"));
        return;
      }
      onSuccess();
    } catch {
      setError(t("networkErrorWhileCreatingMailbox"));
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
        setError(data?.error || t("couldNotLaunchDemoInbox"));
        return;
      }
      onSuccess();
    } catch {
      setError(t("networkError"));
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
            alt={t("zinqMail")}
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
              {mode === "register" ? t("setUpYourServer") : t("signInToName", { name: companyBranding?.name || "Zinq Mail" })}
            </h1>
            <p className="mt-1 text-[13px] text-[var(--env-muted)]">
              {mode === "register"
                ? t("createTheFirstAdministratorMailbox")
                : t("enterYourEmailAndPassword")}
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
                {t("accountScheduledDeletionUntil", {
                  date: new Date(deletion.purgeAfter).toLocaleDateString(undefined, {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  }),
                })}
              </p>
              <button
                type="button"
                onClick={cancelDeletion}
                disabled={loading}
                className="w-full h-9 rounded-full sl-btn-primary text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {loading ? t("cancelling") : t("cancelDeletion")}
              </button>
              <button
                type="button"
                onClick={() => setDeletion(null)}
                className="w-full h-9 rounded-full border border-[var(--env-card-border)] text-sm cursor-pointer"
              >{t("keepTheDeletion")}</button>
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
                  setError(t("passwordMustBeAtLeast"));
                  return;
                }
                if (newPassword !== confirmNewPassword) {
                  setError(t("passwordsDoNotMatch"));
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
                    setError(data.error || t("couldNotUpdatePassword"));
                    return;
                  }
                  onSuccess();
                } catch {
                  setError(t("networkErrorWhileUpdatingPassword"));
                } finally {
                  setLoading(false);
                }
              }}
              className="space-y-4"
            >
              <AccountNameField email={email} />
              <div className="text-sm font-semibold text-[var(--env-ink)]">{t("chooseANewPassword")}</div>
              <p className="text-xs text-[var(--env-muted)]">{t("yourAdministratorSetATemporary")}</p>
              <div>
                <label htmlFor="login-new-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">{t("newPassword")}</label>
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
                  placeholder={t("atLeast10Characters")}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-input-bg)] text-sm"
                />
              </div>
              <div>
                <label htmlFor="login-confirm-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">{t("confirmNewPassword")}</label>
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
                  placeholder={t("repeatPassword")}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-input-bg)] text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[var(--env-accent)] hover:bg-[var(--env-accent-hover)] text-[var(--env-on-accent)] text-sm font-medium transition disabled:opacity-50 cursor-pointer"
              >
                {loading ? t("saving") : t("setPasswordAndSignIn")}
              </button>
            </form>
          ) : mode === "login" ? (
            <form onSubmit={handleLogin} data-form-type="login" className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-[var(--env-muted)] mb-1">{t("emailAddress")}</label>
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
                  placeholder={t("emailPlaceholder", { domain: domains[0]?.name || "yourcompany.com" })}
                  className="w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-transparent text-sm transition zinq-input-focus"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">{t("password")}</label>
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
                  >{t("forgotPassword")}</Link>
                </div>
              </div>
              {requires2fa && (
                <div>
                  <label htmlFor="login-code" className="block text-xs font-medium text-[var(--env-muted)] mb-1.5">{t("authenticatorOrBackupCode")}</label>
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
                    placeholder={t("n123456OrAbcdEfgh")}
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
                {loading ? t("signingIn") : t("signIn")}
              </button>
              {passkeysWorkHere && <PasskeySignInButton onSuccess={onSuccess} onError={setError} />}
              <button
                type="button"
                onClick={companySignIn}
                className="w-full text-center text-xs font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
              >{t("signInWithCompanyAccount")}</button>
            </form>
          ) : (
            <form onSubmit={handleRegister} data-form-type="register" className="space-y-4">
              <AccountNameField email={registerAddress} />
              <div>
                <label htmlFor="register-name" className="block text-xs font-medium text-[var(--env-muted)] mb-1">{t("fullName")}</label>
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
                  placeholder={t("yourFullName")}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full h-9 px-3 rounded-xl border bg-transparent text-sm focus:outline-none focus:border-[var(--env-accent)] focus:ring-2 focus:ring-[var(--env-accent)]/20"
                />
              </div>
              <div>
                <label htmlFor="register-username" className="block text-xs font-medium text-[var(--env-muted)] mb-1">{t("mailboxAddress")}</label>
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
                    placeholder={t("you")}
                    className="flex-1 min-w-0 h-9 px-3 bg-transparent text-sm focus:outline-none"
                  />
                  <span className="flex items-center px-1 text-[var(--env-muted)] text-sm">
                    @
                  </span>
                  <ZinqSelect
                    aria-label={t("domain")}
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
                <label htmlFor="register-password" className="block text-xs font-medium text-[var(--env-muted)] mb-1">{t("password")}</label>
                <PasswordInputWithGenerator
                  id="register-password"
                  value={password}
                  onChange={setPassword}
                  minLength={6}
                  placeholder={t("atLeast6Characters")}
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-9 rounded-full sl-btn-primary text-sm font-medium flex items-center justify-center cursor-pointer"
              >
                {loading ? t("creating") : t("createMailbox")}
              </button>
              <p className="text-center text-xs text-[var(--env-muted)]">{t("alreadySetUp")}{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError("");
                  }}
                  className="font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                >{t("signIn")}</button>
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
                <Terminal className="h-3.5 w-3.5 text-[var(--env-muted)]" />{t("openDemoInbox")}</button>
            </div>
          )}
        </div>
        {mode === "login" && !companyBranding && (
          <p className="mt-4 text-xs text-[var(--env-muted)]">{t("newToZinq")}{" "}
            <Link href="/signup" className="font-medium text-[var(--env-accent-ink)] hover:underline">{t("startAFreeTrial")}</Link>
          </p>
        )}
        <footer className="mt-6 flex items-center gap-4 text-xs text-[var(--env-muted)]">
          <Link href="/privacy" className="hover:underline">{t("privacy")}</Link>
          <span aria-hidden className="opacity-40">/</span>
          <Link href="/terms" className="hover:underline">{t("terms")}</Link>
          <span aria-hidden className="opacity-40">/</span>
          <Link href="/security" className="hover:underline">{t("security")}</Link>
        </footer>
      </main>
    </div>
  );
}
