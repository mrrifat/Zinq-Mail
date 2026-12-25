"use client";

import { useTranslations } from "next-intl";
import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import QRCode from "qrcode";
import { AccountNameField } from "@/components/AccountNameField";
import { CompanyLogo } from "@/components/CompanyLogo";
import type { CompanyBranding } from "@/lib/company-look";

interface InviteInfo {
  email: string;
  name: string;
  role: string;
  orgName: string;
  expiresAt: string;
}

interface TotpSetup {
  secret: string;
  uri: string;
  enrollToken: string;
}

export default function AcceptInvitePage() {
  const t = useTranslations("auth");
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const token = typeof params?.token === "string" ? params.token : "";

  const [loading, setLoading] = useState(Boolean(token));
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [branding, setBranding] = useState<CompanyBranding | null>(null);
  const [totp, setTotp] = useState<TotpSetup | null>(null);
  const [qrUrl, setQrUrl] = useState("");
  const [error, setError] = useState(() => (token ? "" : t("missingInvitationLink")));

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [enable2fa, setEnable2fa] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`/api/auth/invite?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(data.error || t("thisInvitationIsInvalidOr"));
          return;
        }
        setInvite(data.invite);
        setBranding(data.companyBranding || null);
        if (data.totp) {
          setTotp(data.totp);
          QRCode.toDataURL(data.totp.uri, { width: 168, margin: 1 })
            .then((u) => active && setQrUrl(u))
            .catch(() => {});
        }
      })
      .catch(() => {
        if (active) setError(t("couldNotLoadInvitation"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 10) {
      setError(t("passwordMustBeAtLeast2"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("passwordsDoNotMatch2"));
      return;
    }
    if (enable2fa && !/^\d{6}$/.test(totpCode.trim())) {
      setError(t("enterThe6DigitCode"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          password,
          enable2fa,
          enrollToken: enable2fa ? totp?.enrollToken : undefined,
          totpCode: enable2fa ? totpCode.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("couldNotActivateMailbox"));
        return;
      }
      if (Array.isArray(data.recoveryCodes) && data.recoveryCodes.length > 0) {
        setRecoveryCodes(data.recoveryCodes);
        return;
      }
      router.push("/");
    } catch {
      setError(t("networkErrorWhileActivatingMailbox"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--env-canvas-bg)] text-[var(--env-text)] flex items-center justify-center p-4">
      <div className="w-full max-w-[440px] bg-[var(--env-card-bg)] border border-[var(--env-card-border)] rounded-2xl p-6 sm:p-7">
        <div className="mb-6">
          {branding?.logoUrl ? (
            <CompanyLogo branding={branding} />
          ) : (
            <>
              <img src="/zinq-logo.svg" alt={t("zinqMail")} className="h-7 dark:hidden" />
              <img src="/zinq-logo-dark.svg" alt={t("zinqMail")} className="h-7 hidden dark:block" />
            </>
          )}
        </div>

        {loading ? (
          <p className="text-[14px] text-[var(--env-muted)]">{t("checkingInvitation")}</p>
        ) : recoveryCodes ? (
          <div className="space-y-4">
            <h1 className="text-[18px] font-semibold">{t("saveYourRecoveryCodes")}</h1>
            <p className="text-[13.5px] text-[var(--env-muted)]">{t("yourMailboxIsActiveWith")}</p>
            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[var(--env-canvas-bg)] border border-[var(--env-card-border)] font-mono text-[13px]">
              {recoveryCodes.map((c) => (
                <div key={c}>{c}</div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="w-full h-9 rounded-full text-[14px] font-medium transition cursor-pointer sl-btn-primary"
            >{t("openInbox")}</button>
          </div>
        ) : !invite ? (
          <div className="space-y-4">
            <h1 className="text-[18px] font-semibold">{t("invitationUnavailable")}</h1>
            <p className="text-[14px] text-[var(--env-danger)]">
              {error || t("thisInvitationIsInvalidOr")}
            </p>
            <p className="text-[13px] text-[var(--env-muted)]">{t("askYourAdministratorToSend")}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} data-form-type="register" className="space-y-4">
            <AccountNameField email={invite.email} />
            <div>
              <h1 className="text-[18px] font-semibold tracking-[-0.01em]">{t("activateYourMailbox")}</h1>
              <p className="mt-1 text-[13.5px] text-[var(--env-muted)]">{t("youHaveBeenInvitedTo", { orgName: invite.orgName })}{" "}
                <span className="font-medium text-[var(--env-text)]">
                  {invite.email}
                </span>
                .
              </p>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-lg bg-[var(--env-danger)]/10 border border-[var(--env-danger)]/30 text-[13px] text-[var(--env-danger)]">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="invite-password" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("password")}</label>
              <input
                type="password"
                required
                minLength={10}
                autoFocus
                id="invite-password"
                name="password"
                autoComplete="new-password"
                data-form-type="password,new"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("atLeast10Characters")}
                className="w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] text-[14px] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
              />
            </div>

            <div>
              <label htmlFor="invite-confirm" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("confirmPassword")}</label>
              <input
                type="password"
                required
                minLength={10}
                id="invite-confirm"
                name="confirm-password"
                autoComplete="new-password"
                data-form-type="password,confirmation"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t("repeatYourPassword")}
                className="w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] text-[14px] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
              />
            </div>

            <div className="pt-2 border-t border-[var(--env-card-border)]">
              <label className="flex items-center gap-2.5 text-[13.5px] font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={enable2fa}
                  onChange={(e) => setEnable2fa(e.target.checked)}
                  className="rounded border-[var(--env-card-border)]"
                />{t("setUpTwoFactorAuthentication")}</label>

              {enable2fa && totp && (
                <div className="mt-3 p-3.5 rounded-xl bg-[var(--env-canvas-bg)] border border-[var(--env-card-border)] space-y-3">
                  <p className="text-[12.5px] text-[var(--env-muted)]">{t("scanThisCodeWithYour")}</p>
                  {qrUrl && (
                    <div className="flex justify-center">
                      <img src={qrUrl} alt={t("n2faQrCode")} className="w-36 h-36 rounded-lg bg-[var(--env-card-bg)] p-1.5" />
                    </div>
                  )}
                  <div className="text-[12px] text-[var(--env-muted)]">{t("manualKey")}{" "}
                    <code className="font-mono text-[var(--env-text)] select-all">
                      {totp.secret}
                    </code>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    name="code"
                    autoComplete="one-time-code"
                    data-form-type="otp,code"
                    aria-label={t("n6DigitCode")}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("n6DigitCode")}
                    className="w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[14px] font-mono focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-full text-[14px] font-medium transition disabled:opacity-50 cursor-pointer sl-btn-primary"
            >
              {submitting ? t("activating") : t("activateMailbox")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
