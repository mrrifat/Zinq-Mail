"use client";

import { useEffect, useState } from "react";
import {
  type ZkStatus,
  createZkKeys,
  forgetOpenedKey,
  loadOpenedKey,
  normalizePhrase,
  openLockedKey,
  rememberOpenedKey,
  unsealAll,
} from "@/lib/crypto/zk-client";
import { ActionButton, Notice, SettingCard, StatusPill, fieldClass, fieldLabelClass } from "./SettingsUi";

type Step = "idle" | "confirm" | "phrase";
type Made = Awaited<ReturnType<typeof createZkKeys>>;

const TURNS_OFF = [
  "AI help: summaries, smart replies, priority and the writer",
  "Translation on our servers (your browser can still translate)",
  "Searching inside email text (sender and subject search still work)",
  "Mail apps over IMAP and SMTP",
  "Reading mail through AI assistants connected to Zinq",
  "Viewing the original message source",
];

/**
 * Zero-knowledge encryption switch. The key and recovery phrase are made in
 * this browser; the server only gets locked copies.
 */
export function ZkCard() {
  const [me, setMe] = useState<{ id: string; email: string } | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [fingerprint, setFingerprint] = useState("");
  const [step, setStep] = useState<Step>("idle");
  const [password, setPassword] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [saved, setSaved] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<ZkStatus | null>(null);
  const [offOpen, setOffOpen] = useState(false);
  const [offSecret, setOffSecret] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/zk", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([zk, meData]) => {
        if (!active) return;
        setEnabled(Boolean(zk?.enabled));
        setFingerprint(zk?.fingerprint || "");
        setStatus(zk);
        if (meData?.user) setMe({ id: meData.user.id, email: meData.user.email });
      })
      .catch(() => active && setEnabled(false));
    return () => {
      active = false;
    };
  }, []);

  async function makeKeys(e: React.FormEvent) {
    e.preventDefault();
    if (!me) return;
    setBusy(true);
    setError("");
    try {
      setMade(await createZkKeys(me.email, password));
      setStep("phrase");
    } catch {
      setError("Could not make your encryption key in this browser. Try another browser.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOn() {
    if (!made || !me) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/zk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, ...made.upload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not turn it on. Try again.");
        if (res.status === 403) {
          setStep("confirm");
          setMade(null);
        }
        return;
      }
      await rememberOpenedKey(me.id, made.privateKey);
      setFingerprint(data.fingerprint || "");
      setEnabled(true);
      setStep("idle");
      setPassword("");
      setMade(null);
      window.dispatchEvent(new Event("zinq:security-changed"));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff(e: React.FormEvent) {
    e.preventDefault();
    if (!me || !status?.privateKeyPassword || !status.privateKeyPhrase) return;
    setBusy(true);
    setError("");
    try {
      // The key: already open in this browser, or opened with the password or phrase typed here.
      const key =
        (await loadOpenedKey(me.id)) ||
        (await openLockedKey(status.privateKeyPassword, offSecret)) ||
        (await openLockedKey(status.privateKeyPhrase, normalizePhrase(offSecret)));
      if (!key) {
        setError("That password or recovery phrase doesn't open your encrypted mail.");
        return;
      }
      if (!status.turningOff) {
        const res = await fetch("/api/zk/turn-off", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: offSecret }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(
            res.status === 403
              ? "Enter your current account password to turn this off."
              : data.error || "Could not start. Try again."
          );
          return;
        }
        setStatus({ ...status, turningOff: true, remaining: data.remaining });
      }
      setProgress({ done: 0, total: status.remaining || 0 });
      const { failed } = await unsealAll(key, (done, total) => setProgress({ done, total }));
      if (failed) {
        setError(
          `${failed} ${failed === 1 ? "email" : "emails"} could not be decrypted, so encryption stays on for now. Try again later.`
        );
        return;
      }
      const fin = await fetch("/api/zk/turn-off", { method: "DELETE" });
      if (!fin.ok) {
        setError("Some mail is still encrypted. Try again to finish.");
        return;
      }
      forgetOpenedKey(me.id);
      setEnabled(false);
      setStatus({ enabled: false });
      setOffOpen(false);
      setOffSecret("");
      setStep("idle");
      window.dispatchEvent(new Event("zinq:security-changed"));
    } catch {
      setError("Something went wrong. Keep this page open and try again to continue where it stopped.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function copyPhrase() {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.phrase);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (enabled === null) return null;

  return (
    <SettingCard
      title="Zero-knowledge encryption"
      description="Lock your stored mail with a key only you hold. Zinq can't read it, and neither can anyone who gets into our servers."
      actions={enabled ? <StatusPill tone="ok">On</StatusPill> : undefined}
    >
      {enabled ? (
        <div className="space-y-2 py-3 text-[13px]">
          <p>
            Your mail is encrypted as soon as it arrives. Older mail is encrypted in the background. Sender, recipients,
            subject and dates stay readable so your inbox list and notifications work.
          </p>
          <p className="text-[var(--env-muted)]">
            If you forget your password, your recovery phrase is the only way back into your mail.
          </p>
          {fingerprint && (
            <p className="text-[var(--env-muted)]">
              Key fingerprint: <span className="font-mono text-[12px] break-all">{fingerprint.toUpperCase()}</span>
            </p>
          )}
          {status?.turningOff && !offOpen && (
            <Notice tone="warn">
              Turning off was started but isn&apos;t finished. New mail is no longer encrypted; older mail still is.
            </Notice>
          )}
          {!offOpen ? (
            <ActionButton onClick={() => setOffOpen(true)}>
              {status?.turningOff ? "Finish turning off" : "Turn off"}
            </ActionButton>
          ) : (
            <form onSubmit={turnOff} className="space-y-3 pt-1">
              <p>
                Your browser will decrypt your stored mail and save it readable again. AI help, search inside email text
                and mail apps come back when it finishes. Keep this page open until then.
              </p>
              <div>
                <label htmlFor="zk-off-password" className={fieldLabelClass}>
                  {status?.turningOff ? "Your password or recovery phrase" : "Your password"}
                </label>
                <input
                  id="zk-off-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  autoFocus
                  value={offSecret}
                  onChange={(e) => setOffSecret(e.target.value)}
                  disabled={busy}
                  className={`${fieldClass} w-full sm:w-72`}
                />
              </div>
              {progress && (
                <p className="text-[var(--env-muted)] tabular-nums" role="status">
                  Decrypting {progress.done.toLocaleString()} of {progress.total.toLocaleString()}…
                </p>
              )}
              {error && <Notice tone="err">{error}</Notice>}
              <div className="flex gap-2">
                <ActionButton type="submit" variant="danger" disabled={busy || !offSecret}>
                  {busy ? "Turning off…" : "Turn off zero-knowledge encryption"}
                </ActionButton>
                {!busy && (
                  <ActionButton
                    variant="ghost"
                    onClick={() => {
                      setOffOpen(false);
                      setError("");
                    }}
                  >
                    Cancel
                  </ActionButton>
                )}
              </div>
            </form>
          )}
        </div>
      ) : step === "idle" ? (
        <div className="space-y-3 py-3 text-[13px]">
          <p>
            Spam checks, virus scans, inbox tabs, the Screener, tracker removal and filters still work: they run the moment
            mail arrives, before it is locked. These turn off:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-[var(--env-muted)]">
            {TURNS_OFF.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <Notice tone="warn">
            People you have given access to your mailbox won&apos;t be able to read encrypted mail. Only you can.
          </Notice>
          <p className="text-[var(--env-muted)]">
            Sender, recipients, subject and dates stay readable. You can turn it off later: your browser then decrypts
            your mail and saves it readable again.
          </p>
          <ActionButton onClick={() => setStep("confirm")} disabled={!me}>
            Set up zero-knowledge encryption
          </ActionButton>
        </div>
      ) : step === "confirm" ? (
        <form onSubmit={makeKeys} className="space-y-3 py-3">
          <div>
            <label htmlFor="zk-setup-password" className={fieldLabelClass}>
              Your password
            </label>
            <input
              id="zk-setup-password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${fieldClass} w-full sm:w-72`}
            />
          </div>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-0.5" />
            <span>
              I understand that if I forget my password and lose my recovery phrase, my mail can&apos;t be recovered by
              anyone, Zinq included.
            </span>
          </label>
          {error && <Notice tone="err">{error}</Notice>}
          <div className="flex gap-2">
            <ActionButton type="submit" disabled={busy || !understood || !password}>
              {busy ? "Making your key…" : "Continue"}
            </ActionButton>
            <ActionButton variant="ghost" onClick={() => setStep("idle")}>
              Cancel
            </ActionButton>
          </div>
        </form>
      ) : (
        <div className="space-y-3 py-3">
          <p className="text-[13px]">
            This is your recovery phrase. Write it down or save it in a password manager. We can&apos;t show it again.
          </p>
          <div className="rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3.5 py-3 font-mono text-[13px] leading-relaxed select-all">
            {made?.phrase}
          </div>
          <ActionButton size="sm" onClick={copyPhrase}>
            {copied ? "Copied" : "Copy phrase"}
          </ActionButton>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5" />
            <span>I saved my recovery phrase somewhere safe.</span>
          </label>
          {error && <Notice tone="err">{error}</Notice>}
          <div className="flex gap-2">
            <ActionButton onClick={turnOn} disabled={busy || !saved}>
              {busy ? "Turning on…" : "Turn on zero-knowledge encryption"}
            </ActionButton>
            <ActionButton
              variant="ghost"
              onClick={() => {
                setStep("idle");
                setMade(null);
                setSaved(false);
              }}
            >
              Cancel
            </ActionButton>
          </div>
        </div>
      )}
    </SettingCard>
  );
}
