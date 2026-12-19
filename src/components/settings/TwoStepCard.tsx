"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Fingerprint, KeyRound, ShieldCheck, ShieldAlert, Smartphone, Trash2 } from "lucide-react";
import { startRegistration } from "@simplewebauthn/browser";
import { TotpQr } from "./TotpQr";

const inputStyle = { backgroundColor: "var(--env-canvas-bg)", borderColor: "var(--env-card-border)" };
const secondaryStyle = { backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" };
const secondaryCls =
  "min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50";
const dangerCls =
  "min-h-[44px] sm:min-h-[34px] rounded-md bg-[#C0262D] px-3 text-[13px] font-medium text-white hover:bg-[#A51F25] cursor-pointer disabled:opacity-50";

/** Six boxes for a 6-digit code: moves to the next box as you type, takes a pasted code, sends when full. */
export function CodeBoxes({
  onComplete,
  disabled,
  autoFocus,
  label,
  resetKey,
}: {
  onComplete: (code: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  label: string;
  resetKey?: number;
}) {
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDigits(Array(6).fill(""));
    if (autoFocus) refs.current[0]?.focus();
  }, [resetKey, autoFocus]);

  function update(next: string[]) {
    setDigits(next);
    if (next.every((d) => d !== "")) onComplete(next.join(""));
  }

  function fill(from: number, text: string) {
    const clean = text.replace(/\D/g, "").slice(0, 6 - from);
    if (!clean) return;
    const next = [...digits];
    for (let i = 0; i < clean.length; i++) next[from + i] = clean[i];
    refs.current[Math.min(from + clean.length, 5)]?.focus();
    update(next);
  }

  return (
    <div role="group" aria-label={label} className="flex gap-1.5">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1}`}
          value={d}
          disabled={disabled}
          maxLength={6}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "");
            if (v.length > 1) return fill(i, v);
            const next = [...digits];
            next[i] = v;
            if (v && i < 5) refs.current[i + 1]?.focus();
            update(next);
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus();
            if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
            if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus();
          }}
          onPaste={(e) => {
            e.preventDefault();
            fill(i, e.clipboardData.getData("text"));
          }}
          onFocus={(e) => e.target.select()}
          style={inputStyle}
          className="h-11 w-10 rounded-md border text-center text-lg font-semibold tabular-nums focus:outline-2 focus:outline-offset-2 focus:outline-[#C94A1E] disabled:opacity-50"
        />
      ))}
    </div>
  );
}

function downloadRecoveryCodes(codes: string[]) {
  const blob = new Blob(
    [
      "Zinq Mail backup codes\n" +
        "Keep these somewhere safe. Each code works once, if you can't use your authenticator app.\n\n" +
        codes.join("\n") +
        "\n",
    ],
    { type: "text/plain;charset=utf-8" }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "zinq-mail-backup-codes.txt";
  a.click();
  URL.revokeObjectURL(url);
}

type Panel = null | "setup" | "off" | "regen" | "passkeys";

interface PasskeyItem {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

function shortDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function TwoStepCard({ initialTotpEnabled }: { initialTotpEnabled: boolean }) {
  const [totpEnabled, setTotpEnabled] = useState(initialTotpEnabled);
  const [passkeys, setPasskeys] = useState<PasskeyItem[] | null>(null);
  const passkeyCount = passkeys ? passkeys.length : null;
  const [addingPasskey, setAddingPasskey] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [secret, setSecret] = useState("");
  const [uri, setUri] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [password, setPassword] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [backupCode, setBackupCode] = useState("");
  const [offCode, setOffCode] = useState("");
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    let active = true;
    const loadPasskeys = () =>
      fetch("/api/settings/passkeys")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => active && Array.isArray(d?.passkeys) && setPasskeys(d.passkeys))
        .catch(() => undefined);
    loadPasskeys();
    fetch("/api/settings/2fa/recovery")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => active && typeof d?.remaining === "number" && setRemaining(d.remaining))
      .catch(() => undefined);
    
    return () => {
      active = false;
    };
  }, []);

  function open(next: Panel) {
    setPanel(next);
    setError("");
    setNote("");
    setPassword("");
    setOffCode("");
    setBackupCode("");
    setUseBackup(false);
    setResetKey((k) => k + 1);
  }

  async function reloadPasskeys() {
    const d = await fetch("/api/settings/passkeys").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (Array.isArray(d?.passkeys)) setPasskeys(d.passkeys);
    window.dispatchEvent(new Event("zinq:security-changed"));
  }

  async function addPasskey() {
    setAddingPasskey(true);
    setError("");
    setNote("");
    try {
      const optRes = await fetch("/api/settings/passkeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "options" }),
      });
      const opt = await optRes.json();
      if (!optRes.ok) throw new Error(opt.error || "Could not start");
      const response = await startRegistration({ optionsJSON: opt.options });
      const verRes = await fetch("/api/settings/passkeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "verify", flowToken: opt.flowToken, response }),
      });
      const ver = await verRes.json();
      if (!verRes.ok) throw new Error(ver.error || "Could not add the passkey");
      setNote("Passkey added. Next time, choose \"Sign in with a passkey\".");
      await reloadPasskeys();
    } catch (err) {
      const text = err instanceof Error ? err.message : "Could not add the passkey";
      if (/InvalidState|already registered/i.test(text)) setError("This device already has a passkey for your account.");
      else if (!/abort|cancel|not allowed/i.test(text)) setError(text);
    } finally {
      setAddingPasskey(false);
    }
  }

  async function removePasskey(p: PasskeyItem) {
    if (!window.confirm(`Remove the passkey "${p.name}"? You can add it again later.`)) return;
    const res = await fetch(`/api/settings/passkeys?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
    if (res.ok) {
      setNote("Passkey removed.");
      await reloadPasskeys();
    } else {
      setError("Could not remove the passkey.");
    }
  }

  async function startSetup() {
    open("setup");
    setCodes(null);
    setBusy(true);
    try {
      const res = await fetch("/api/settings/2fa", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not start setup. Try again.");
        return;
      }
      setSecret(data.secret);
      setUri(data.uri || "");
    } finally {
      setBusy(false);
    }
  }

  async function confirmSetup(code: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/settings/2fa", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error === "Invalid authenticator code" ? "That code didn't match. Check the app and try the new code." : data.error || "That code didn't match.");
        setResetKey((k) => k + 1);
        return;
      }
      setTotpEnabled(true);
      setSecret("");
      setUri("");
      setPanel(null);
      if (Array.isArray(data.recoveryCodes)) {
        setCodes(data.recoveryCodes);
        setRemaining(data.recoveryCodes.length);
      }
      window.dispatchEvent(new CustomEvent("zinq:security-changed", { detail: { totpEnabled: true } }));
      setNote("Authenticator app is on. Save your backup codes below, they are shown only once.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff(e: React.FormEvent) {
    e.preventDefault();
    const code = useBackup ? backupCode : offCode;
    if (!code) {
      setError(useBackup ? "Enter one of your backup codes." : "Enter the 6-digit code from your app.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/settings/2fa", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not turn it off.");
        setResetKey((k) => k + 1);
        setOffCode("");
        return;
      }
      setTotpEnabled(false);
      setCodes(null);
      setRemaining(0);
      setPanel(null);
      setNote("Authenticator app is off.");
      window.dispatchEvent(new CustomEvent("zinq:security-changed", { detail: { totpEnabled: false } }));
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/settings/2fa/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not make new codes.");
        return;
      }
      setCodes(data.codes || []);
      setRemaining(data.remaining ?? 0);
      setPanel(null);
      setNote("New backup codes are ready. Your old codes no longer work.");
    } finally {
      setBusy(false);
    }
  }

  const protectedNow = totpEnabled || (passkeyCount ?? 0) > 0;
  const summary = [
    totpEnabled ? "Authenticator app on" : null,
    passkeyCount ? `${passkeyCount} passkey${passkeyCount === 1 ? "" : "s"}` : null,
    totpEnabled && remaining !== null ? `${remaining} backup code${remaining === 1 ? "" : "s"} left` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const lowCodes = totpEnabled && remaining !== null && remaining <= 3;

  return (
    <section id="two-step" className="pt-6 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-[var(--env-text)]">Two-step sign-in</h3>
        <p className="mt-0.5 text-xs text-[var(--env-muted)]">
          A second step after your password, so a stolen password alone can&apos;t open your mailbox.
        </p>
      </div>

      <div
        role="status"
        className="flex items-start gap-3 rounded-lg border px-3.5 py-3"
        style={{ borderColor: protectedNow ? "rgba(30,127,74,.35)" : "rgba(161,92,7,.35)" }}
      >
        {protectedNow ? (
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#1E7F4A] dark:text-[#4CC38A]" aria-hidden />
        ) : (
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#A15C07] dark:text-[#E0A24A]" aria-hidden />
        )}
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-[var(--env-text)]">
            {protectedNow ? "Your account has two-step sign-in" : "Only your password protects this account"}
          </div>
          <div className="text-xs text-[var(--env-muted)]">
            {protectedNow ? summary : "Turn on an authenticator app or add a passkey. It takes about a minute."}
          </div>
        </div>
      </div>

      {note && (
        <p role="status" className="flex items-center gap-1.5 text-xs text-[#1E7F4A] dark:text-[#4CC38A]">
          <Check className="h-3.5 w-3.5" aria-hidden />
          {note}
        </p>
      )}

      <div className="divide-y divide-[var(--env-card-border)] border-y border-[var(--env-card-border)]">
        {/* Authenticator app */}
        <div className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[var(--env-muted)]" aria-hidden />
              <div>
                <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--env-text)]">
                  Authenticator app
                  <span
                    className={`text-[11px] font-medium ${totpEnabled ? "text-[#1E7F4A] dark:text-[#4CC38A]" : "text-[var(--env-muted)]"}`}
                  >
                    {totpEnabled ? "On" : "Off"}
                  </span>
                </div>
                <div className="text-xs text-[var(--env-muted)]">
                  A 6-digit code from Google Authenticator, Microsoft Authenticator, 1Password or a similar app.
                </div>
              </div>
            </div>
            {panel !== "setup" && panel !== "off" && (
              <button
                type="button"
                onClick={totpEnabled ? () => open("off") : startSetup}
                style={secondaryStyle}
                className={secondaryCls}
              >
                {totpEnabled ? "Turn off" : "Set up"}
              </button>
            )}
          </div>

          {panel === "setup" && (
            <div className="mt-3 ml-0 sm:ml-6 space-y-4 border-l-2 border-[var(--env-card-border)] pl-4">
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--env-text)]">
                  <span className="text-[var(--env-muted)]">1.</span> Scan this code with your authenticator app
                </div>
                {busy && !uri && <div className="text-xs text-[var(--env-muted)]">Preparing...</div>}
                {uri && <TotpQr uri={uri} size={160} />}
                {secret && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--env-muted)]">
                    Can&apos;t scan? Type this key instead:
                    <code className="rounded-md bg-black/5 px-2 py-1 font-mono text-[var(--env-text)] dark:bg-white/10">
                      {secret.replace(/(.{4})/g, "$1 ").trim()}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(secret);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--env-text)] cursor-pointer"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--env-text)]">
                  <span className="text-[var(--env-muted)]">2.</span> Enter the 6-digit code the app shows
                </div>
                <CodeBoxes
                  label="Code from your authenticator app"
                  onComplete={confirmSetup}
                  disabled={busy || !secret}
                  autoFocus={Boolean(secret)}
                  resetKey={resetKey}
                />
                {error && <p className="text-xs text-[#C0262D] dark:text-red-300">{error}</p>}
                {busy && secret && <p className="text-xs text-[var(--env-muted)]">Checking...</p>}
              </div>
              <button type="button" onClick={() => open(null)} className="text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer">
                Cancel
              </button>
            </div>
          )}

          {panel === "off" && (
            <form onSubmit={turnOff} className="mt-3 sm:ml-6 space-y-3 border-l-2 border-[var(--env-card-border)] pl-4">
              <p className="text-xs text-[var(--env-muted)]">
                To turn off the authenticator app, confirm it&apos;s you with your password and a current code.
              </p>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                aria-label="Your password"
                style={inputStyle}
                className="min-h-[36px] w-full max-w-xs rounded-md border px-3 text-[13px]"
              />
              {useBackup ? (
                <input
                  type="text"
                  value={backupCode}
                  onChange={(e) => setBackupCode(e.target.value)}
                  placeholder="Backup code"
                  aria-label="Backup code"
                  style={inputStyle}
                  className="min-h-[36px] w-full max-w-xs rounded-md border px-3 font-mono text-[13px]"
                />
              ) : (
                <CodeBoxes label="Code from your authenticator app" onComplete={setOffCode} disabled={busy} resetKey={resetKey} />
              )}
              <button
                type="button"
                onClick={() => {
                  setUseBackup((v) => !v);
                  setError("");
                }}
                className="block text-xs font-medium text-[var(--env-muted)] underline-offset-2 hover:underline cursor-pointer"
              >
                {useBackup ? "Use a code from the app instead" : "Lost your phone? Use a backup code"}
              </button>
              {error && <p className="text-xs text-[#C0262D] dark:text-red-300">{error}</p>}
              <div className="flex items-center gap-3">
                <button type="submit" disabled={busy} className={dangerCls}>
                  {busy ? "Turning off..." : "Turn off"}
                </button>
                <button type="button" onClick={() => open(null)} className="text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer">
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Passkeys */}
        <div className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <Fingerprint className="mt-0.5 h-4 w-4 shrink-0 text-[var(--env-muted)]" aria-hidden />
              <div>
                <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--env-text)]">
                  Passkeys
                  <span
                    className={`text-[11px] font-medium ${passkeyCount ? "text-[#1E7F4A] dark:text-[#4CC38A]" : "text-[var(--env-muted)]"}`}
                  >
                    {passkeyCount === null ? "" : passkeyCount ? `${passkeyCount} added` : "None"}
                  </span>
                </div>
                <div className="text-xs text-[var(--env-muted)]">
                  Sign in with your fingerprint, face or device PIN. Nothing to type, and it can&apos;t be phished.
                </div>
              </div>
            </div>
            {panel !== "passkeys" && (
              <button
                type="button"
                onClick={() => {
                  open("passkeys");
                  if (!passkeyCount) void addPasskey();
                }}
                style={secondaryStyle}
                className={secondaryCls}
              >
                {passkeyCount ? "Manage" : "Add a passkey"}
              </button>
            )}
          </div>
          {panel === "passkeys" && (
            <div className="mt-3 sm:ml-6 space-y-2 border-l-2 border-[var(--env-card-border)] pl-4">
              {(passkeys || []).map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 py-1">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[var(--env-text)]">{p.name}</div>
                    <div className="text-[11px] tabular-nums text-[var(--env-muted)]">
                      Added {shortDate(p.created_at)}
                      {p.last_used_at ? `, last used ${shortDate(p.last_used_at)}` : ", not used yet"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removePasskey(p)}
                    aria-label={`Remove ${p.name}`}
                    title="Remove"
                    className="rounded-md p-2 text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-[#C0262D] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {passkeys && passkeys.length > 0 && (
                <p className="text-[11px] text-[var(--env-muted)]">If a passkey stops working, remove it and add it again.</p>
              )}
              {error && <p className="text-xs text-[#C0262D] dark:text-red-300">{error}</p>}
              <div className="flex items-center gap-3 pt-1">
                {typeof window !== "undefined" && "PublicKeyCredential" in window ? (
                  <button type="button" onClick={() => void addPasskey()} disabled={addingPasskey} style={secondaryStyle} className={secondaryCls}>
                    {addingPasskey ? "Waiting for your device..." : passkeyCount ? "Add another passkey" : "Add a passkey"}
                  </button>
                ) : (
                  <span className="text-xs text-[var(--env-muted)]">This browser doesn&apos;t support passkeys.</span>
                )}
                <button type="button" onClick={() => open(null)} className="text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer">
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Backup codes */}
        {totpEnabled && (
          <div className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--env-muted)]" aria-hidden />
                <div>
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--env-text)]">
                    Backup codes
                    <span
                      className={`text-[11px] font-medium tabular-nums ${lowCodes ? "text-[#A15C07] dark:text-[#E0A24A]" : "text-[var(--env-muted)]"}`}
                    >
                      {remaining === null ? "" : `${remaining} left`}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--env-muted)]">
                    {lowCodes
                      ? "You're running low. Make new codes so you can still get in if you lose your phone."
                      : "Each code works once, if you can't use your authenticator app."}
                  </div>
                </div>
              </div>
              {panel !== "regen" && (
                <button type="button" onClick={() => open("regen")} style={secondaryStyle} className={secondaryCls}>
                  Make new codes
                </button>
              )}
            </div>
            {panel === "regen" && (
              <form onSubmit={regenerate} className="mt-3 sm:ml-6 space-y-2 border-l-2 border-[var(--env-card-border)] pl-4">
                <p className="text-xs text-[var(--env-muted)]">Your old codes will stop working.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your password"
                    aria-label="Your password"
                    style={inputStyle}
                    className="min-h-[36px] w-48 rounded-md border px-3 text-[13px]"
                  />
                  <button type="submit" disabled={busy} style={secondaryStyle} className={secondaryCls}>
                    {busy ? "Making codes..." : "Make 10 new codes"}
                  </button>
                  <button type="button" onClick={() => open(null)} className="text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer">
                    Cancel
                  </button>
                </div>
                {error && <p className="text-xs text-[#C0262D] dark:text-red-300">{error}</p>}
              </form>
            )}
          </div>
        )}
      </div>

      {codes && codes.length > 0 && (
        <div className="space-y-2.5 rounded-lg border border-[var(--env-card-border)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--env-text)]">
              <span className="text-[var(--env-muted)]">3.</span> Save your backup codes (shown once)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(codes.join("\n"));
                  setNote("Backup codes copied.");
                }}
                style={secondaryStyle}
                className={secondaryCls}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden />
                Copy
              </button>
              <button type="button" onClick={() => downloadRecoveryCodes(codes)} style={secondaryStyle} className={secondaryCls}>
                Download
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-xs sm:grid-cols-5">
            {codes.map((c) => (
              <code key={c} className="rounded-md bg-black/5 px-2 py-1 text-center text-[var(--env-text)] dark:bg-white/10">
                {c}
              </code>
            ))}
          </div>
          <button type="button" onClick={() => setCodes(null)} className="text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer">
            I&apos;ve saved them
          </button>
        </div>
      )}
    </section>
  );
}
