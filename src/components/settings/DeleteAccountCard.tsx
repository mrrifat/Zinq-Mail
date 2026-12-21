"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Notice, SettingCard, buttonClass, fieldClass, fieldLabelClass } from "./SettingsUi";

interface Info {
  allowed: boolean;
  reason?: "member" | "last_owner" | "owner";
  graceDays: number;
  has2fa: boolean;
  hasRecoveryEmail: boolean;
  personalActive: boolean;
}

/**
 * Settings > Account > Delete account. Free and Personal users delete their
 * own account (14-day grace period); people in a business organisation are
 * told who can remove them.
 */
export function DeleteAccountCard({ email }: { email: string }) {
  const t = useTranslations("settings");
  const [info, setInfo] = useState<Info | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ purgeAfter: string; emailed: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/account/delete")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setInfo(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!info) return null;

  const secondary = buttonClass("secondary");
  const input = `${fieldClass} w-full`;
  const label = fieldLabelClass;

  if (!info.allowed) {
    return (
      <SettingCard title={t("deleteAccount")}>
        <p className="text-[13px] text-[var(--env-muted)] max-w-[480px]">
          {info.reason === "last_owner"
            ? "You're the only owner of this organisation. To close everything, delete the organisation from Admin > Settings."
            : info.reason === "owner"
              ? t("yourMailboxBelongsToYour")
              : t("yourMailboxBelongsToYour2")}
        </p>
      </SettingCard>
    );
  }

  const when = (iso: string) =>
    new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, totpCode: totp || undefined, confirmEmail: confirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Something went wrong. Try again.");
        return;
      }
      setDone({ purgeAfter: data.purgeAfter, emailed: Boolean(data.emailed) });
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <SettingCard title={t("deleteAccount")}>
        <div className="space-y-3 max-w-[480px] text-[14px] leading-6">
          <p>{t("yourAccountIsSwitchedOff")}{" "}<span className="font-medium">{when(done.purgeAfter)}</span>.
          </p>
          <p className="text-[13px] text-[var(--env-muted)]">
            {done.emailed
              ? t("weSentALinkTo")
              : t("changedYourMindSignIn")}
          </p>
          <a href="/login" className={`${secondary} inline-flex items-center`}>{t("close")}</a>
        </div>
      </SettingCard>
    );
  }

  return (
    <SettingCard
      title={t("deleteAccount")}
      description={`Permanently delete ${email} with all its mail, contacts, calendars and settings. You have ${info.graceDays} days to change your mind.`}
    >
      {!open ? (
        <div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={buttonClass("danger")}
          >{t("deleteAccount")}</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 max-w-[520px]">
          <ul className="text-[13px] leading-6 text-[var(--env-muted)] list-disc pl-5 space-y-0.5">
            <li>{t("youLlBeSignedOut")}</li>
            <li>{t("mailSentToYourAddress")}</li>
            <li>{t("yourAddressIsNeverGiven")}</li>
            {info.personalActive && <li>{t("yourPersonalPlanIsCancelled")}</li>}
            {!info.hasRecoveryEmail && (
              <li>{t("youHaveNoRecoveryEmail")}</li>
            )}
          </ul>
          <div>
            <a href="/api/settings/export" className="text-[13px] font-medium underline">{t("downloadMyMailFirst")}</a>
          </div>
          <div>
            <label className={label} htmlFor="del-password">{t("password")}</label>
            <input
              id="del-password"
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={input}
            />
          </div>
          {info.has2fa && (
            <div>
              <label className={label} htmlFor="del-totp">{t("authenticatorOrBackupCode")}</label>
              <input
                id="del-totp"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={16}
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                className={`${input} sm:w-44 tabular-nums`}
              />
            </div>
          )}
          <div>
            <label className={label} htmlFor="del-confirm">{t("type")}{" "}<span className="font-semibold">{email}</span>{" "}{t("toConfirm")}</label>
            <input
              id="del-confirm"
              required
              autoComplete="off"
              spellCheck={false}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={input}
            />
          </div>
          {error && <Notice tone="err">{error}</Notice>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || confirm.trim().toLowerCase() !== email.toLowerCase() || !password}
              className={buttonClass("destructive")}
            >
              {busy ? t("pleaseWait") : t("deleteMyAccount")}
            </button>
            <button
              type="button"
              className={buttonClass("ghost")}
              onClick={() => {
                setOpen(false);
                setError("");
                setPassword("");
                setTotp("");
                setConfirm("");
              }}
            >{t("cancel")}</button>
          </div>
        </form>
      )}
    </SettingCard>
  );
}
