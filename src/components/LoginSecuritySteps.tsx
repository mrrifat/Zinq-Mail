"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Fingerprint, ShieldCheck } from "lucide-react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";

const inputClass =
  "w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-copper-500";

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
          setError(data.error || "Could not start setup");
          return;
        }
        setSecret(data.secret);
        setEnrollToken(data.enrollToken);
        setQr(await QRCode.toDataURL(data.uri, { width: 180, margin: 1 }));
      })
      .catch(() => active && setError("Network error"));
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
        setError(data.error || "That code didn't work");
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
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-start gap-2 text-sm">
        <ShieldCheck className="h-5 w-5 shrink-0 text-copper-600" aria-hidden />
        <p>
          Your organisation requires two-factor authentication. Scan this code with an authenticator app (Google
          Authenticator, Microsoft Authenticator, 1Password...), then enter the 6-digit code it shows.
        </p>
      </div>
      {error && (
        <div className="px-3 py-2 rounded-2xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">{error}</div>
      )}
      {qr && (
        <div className="flex flex-col items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Two-factor setup QR code" width={180} height={180} className="rounded-xl bg-white p-1" />
          <code className="text-[11px] break-all text-slate-500 dark:text-zinc-400">{secret}</code>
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
        aria-label="6-digit code"
        className={inputClass}
      />
      <button
        type="submit"
        disabled={loading || !enrollToken}
        className="w-full py-2.5 rounded-2xl sl-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
      >
        {loading ? "Checking..." : "Turn on 2FA and sign in"}
      </button>
      <button type="button" onClick={onCancel} className="w-full text-xs text-slate-500 underline cursor-pointer">
        Back to sign in
      </button>
    </form>
  );
}

/** "Sign in with a passkey" button: no email or password needed. */
export function PasskeySignInButton({ onSuccess, onError }: { onSuccess: () => void; onError: (msg: string) => void }) {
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
      if (!optRes.ok) throw new Error(opt.error || "Could not start");
      const response = await startAuthentication({ optionsJSON: opt.options });
      const res = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "verify", flowToken: opt.flowToken, response }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Passkey sign-in failed");
      onSuccess();
    } catch (err) {
      const text = err instanceof Error ? err.message : "Passkey sign-in failed";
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
      className="w-full py-2.5 rounded-2xl border border-slate-200 dark:border-zinc-700 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-60"
    >
      <Fingerprint className="h-4 w-4" aria-hidden />
      {loading ? "Waiting for your device..." : "Sign in with a passkey"}
    </button>
  );
}
