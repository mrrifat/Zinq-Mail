"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Fingerprint, ShieldCheck } from "lucide-react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";

const inputClass =
  "w-full px-3.5 py-2.5 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-row-hover)] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-copper-500";

/** Shown when the user's organisation requires 2FA and they haven't set it up yet. */
export function TwoFactorSetupPanel({
  setupToken,
  onSuccess,
  onCancel,
}: {
  setupToken: string;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("auth");
  const [secret, setSecret] = useState("");
  const [qr, setQr] = useState("");
  const [enrollToken, setEnrollToken] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/2fa-setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ setupToken }),
    })
      .then(async (r) => {
        const data = await r.json();
        if (!active) return;
        if (!r.ok) {
          setError(data.error || t("couldNotStartSetup"));
          return;
        }
        setSecret(data.secret);
        setEnrollToken(data.enrollToken);
        setQr(await QRCode.toDataURL(data.uri, { width: 180, margin: 1 }));
      })
      .catch(() => active && setError(t("networkError")));
    return () => {
      active = false;
    };
  }, [setupToken]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/2fa-setup", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enrollToken, code: code.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("thatCodeDidnTWork"));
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
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-start gap-2 text-sm">
        <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--env-accent-ink)]" aria-hidden />
        <p>{t("yourOrganisationRequiresTwoFactor")}</p>
      </div>
      {error && (
        <div className="px-3 py-2 rounded-2xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">{error}</div>
      )}
      {qr && (
        <div className="flex flex-col items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={t("twoFactorSetupQrCode")} width={180} height={180} className="rounded-xl bg-white p-1" />
          <code className="text-[12px] break-all text-[var(--env-muted)]">{secret}</code>
        </div>
      )}
      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="123456"
        aria-label={t("n6DigitCode")}
        className={inputClass}
      />
      <button
        type="submit"
        disabled={loading || !enrollToken}
        className="w-full py-2.5 rounded-2xl sl-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
      >
        {loading ? t("checking") : t("turnOn2faAndSign")}
      </button>
      <button type="button" onClick={onCancel} className="w-full text-xs text-[var(--env-muted)] underline cursor-pointer">{t("backToSignIn")}</button>
    </form>
  );
}

/** "Sign in with a passkey" button: no email or password needed. */
export function PasskeySignInButton({ onSuccess, onError }: { onSuccess: () => void; onError: (msg: string) => void }) {
  const t = useTranslations("auth");
  const [supported, setSupported] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(browserSupportsWebAuthn());
  }, []);

  if (!supported) return null;

  async function signIn() {
    setLoading(true);
    try {
      const optRes = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "options" }),
      });
      const opt = await optRes.json();
      if (!optRes.ok) throw new Error(opt.error || t("couldNotStart"));
      const response = await startAuthentication({ optionsJSON: opt.options });
      const res = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "verify", flowToken: opt.flowToken, response }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("passkeySignInFailed"));
      onSuccess();
    } catch (err) {
      const text = err instanceof Error ? err.message : t("passkeySignInFailed");
      if (!/abort|cancel|not allowed/i.test(text)) onError(text);
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={signIn}
      disabled={loading}
      className="w-full py-2.5 rounded-2xl border border-[var(--env-card-border)] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--env-row-hover)] disabled:opacity-60"
    >
      <Fingerprint className="h-4 w-4" aria-hidden />
      {loading ? t("waitingForYourDevice") : t("signInWithAPasskey")}
    </button>
  );
}
