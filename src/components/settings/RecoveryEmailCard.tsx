"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { SettingCard } from "./SettingsUi";
import { sendRequest } from "@/lib/client-request";

/**
 * Recovery email with proof of ownership: the address is saved only after
 * the user types the 6-digit code we send to it.
 */
export function RecoveryEmailCard() {
  const t = useTranslations("settings");
  const [current, setCurrent] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/settings/recovery-email")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active) setCurrent(d?.recoveryEmail ?? "");
      })
      .catch(() => {
        if (active) setCurrent("");
      });
    return () => {
      active = false;
    };
  }, []);

  async function call(method: "POST" | "PUT" | "DELETE", body?: unknown) {
    setBusy(true);
    setError("");
    try {
      const res = await sendRequest("/api/settings/recovery-email", {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || t("somethingWentWrongTryAgain"));
        return null;
      }
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    if (await call("POST", { email: email.trim() })) {
      setCodeSent(true);
      setCode("");
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const data = await call("PUT", { email: email.trim(), code: code.trim() });
    if (data) {
      setCurrent(data.recoveryEmail);
      window.dispatchEvent(new Event("zinq:security-changed"));
      setEditing(false);
      setCodeSent(false);
      setEmail("");
      setCode("");
      window.dispatchEvent(new Event("zinq:recovery-email-changed"));
    }
  }

  async function remove() {
    const data = await call("DELETE");
    if (data) {
      setCurrent("");
      window.dispatchEvent(new Event("zinq:security-changed"));
    }
  }

  const input =
    "h-9 w-full sm:w-64 rounded-md border px-3 text-sm bg-[var(--env-canvas-bg)] border-[var(--env-card-border)]";
  const secondary =
    "h-9 px-3 rounded-md border text-sm font-medium border-[var(--env-card-border)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50";

  return (
    <SettingCard
      title={t("recoveryEmail")}
      description={t("whereWeSendPasswordResets")}
    >
      {current === null ? null : !editing ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            {current ? (
              <>
                <span className="font-medium">{current}</span>
                <span className="text-[var(--env-muted)]">{" "}{t("verified")}</span>
              </>
            ) : (
              <span className="text-[var(--env-muted)]">{t("noRecoveryEmailYet")}</span>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" className={secondary} onClick={() => setEditing(true)}>
              {current ? t("change") : t("addRecoveryEmail")}
            </button>
            {current && (
              <button type="button" className={secondary} onClick={remove} disabled={busy}>{t("remove")}</button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={codeSent ? verify : sendCode} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              required
              autoFocus={!codeSent}
              disabled={codeSent}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-label={t("recoveryEmailAddress")}
              className={input}
            />
            {codeSent && (
              <input
                required
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={t("n6DigitCode")}
                aria-label={t("verificationCode")}
                className={`${input} sm:w-36 tabular-nums tracking-[0.15em]`}
              />
            )}
          </div>
          {codeSent && (
            <p className="text-[13px] text-[var(--env-muted)]">{t("weSentACodeTo", { trim: email.trim() })}{" "}
              <button type="button" onClick={() => void sendCode()} disabled={busy} className="underline cursor-pointer">{t("sendANewCode")}</button>
            </p>
          )}
          {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="h-9 px-4 rounded-md btn-zinq-primary text-sm font-medium cursor-pointer">
              {busy ? t("pleaseWait") : codeSent ? t("verify") : t("sendCode")}
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                setEditing(false);
                setCodeSent(false);
                setError("");
                setCode("");
              }}
            >{t("cancel")}</button>
          </div>
        </form>
      )}
    </SettingCard>
  );
}
