"use client";

import { useTranslations } from "next-intl";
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
  const t = useTranslations("settings");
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
      title={t("zeroKnowledgeEncryption")}
      description={t("lockYourStoredMailWith")}
      actions={enabled ? <StatusPill tone="ok">{t("on2")}</StatusPill> : undefined}
    >
      {enabled ? (
        <div className="space-y-2 py-3 text-[13px]">
          <p>{t("yourMailIsEncryptedAs")}</p>
          <p className="text-[var(--env-muted)]">{t("ifYouForgetYourPassword")}</p>
          {fingerprint && (
            <p className="text-[var(--env-muted)]">{t("keyFingerprint")}{" "}<span className="font-mono text-[12px] break-all">{fingerprint.toUpperCase()}</span>
            </p>
          )}
          {status?.turningOff && !offOpen && (
            <Notice tone="warn">{t("turningOffWasStartedBut")}</Notice>
          )}
          {!offOpen ? (
            <ActionButton onClick={() => setOffOpen(true)}>
              {status?.turningOff ? t("finishTurningOff") : t("turnOff")}
            </ActionButton>
          ) : (
            <form onSubmit={turnOff} className="space-y-3 pt-1">
              <p>{t("yourBrowserWillDecryptYour")}</p>
              <div>
                <label htmlFor="zk-off-password" className={fieldLabelClass}>
                  {status?.turningOff ? t("yourPasswordOrRecoveryPhrase") : t("yourPassword")}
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
                <p className="text-[var(--env-muted)] tabular-nums" role="status">{t("decryptingTolocalestringOfTolocalestring2", { toLocaleString: progress.done.toLocaleString(), toLocaleString2: progress.total.toLocaleString() })}</p>
              )}
              {error && <Notice tone="err">{error}</Notice>}
              <div className="flex gap-2">
                <ActionButton type="submit" variant="danger" disabled={busy || !offSecret}>
                  {busy ? t("turningOff2") : t("turnOffZeroKnowledgeEncryption")}
                </ActionButton>
                {!busy && (
                  <ActionButton
                    variant="ghost"
                    onClick={() => {
                      setOffOpen(false);
                      setError("");
                    }}
                  >{t("cancel")}</ActionButton>
                )}
              </div>
            </form>
          )}
        </div>
      ) : step === "idle" ? (
        <div className="space-y-3 py-3 text-[13px]">
          <p>{t("spamChecksVirusScansInbox")}</p>
          <ul className="list-disc pl-5 space-y-1 text-[var(--env-muted)]">
            {TURNS_OFF.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <Notice tone="warn">{t("peopleYouHaveGivenAccess")}</Notice>
          <p className="text-[var(--env-muted)]">{t("senderRecipientsSubjectAndDates")}</p>
          <ActionButton onClick={() => setStep("confirm")} disabled={!me}>{t("setUpZeroKnowledgeEncryption")}</ActionButton>
        </div>
      ) : step === "confirm" ? (
        <form onSubmit={makeKeys} className="space-y-3 py-3">
          <div>
            <label htmlFor="zk-setup-password" className={fieldLabelClass}>{t("yourPassword")}</label>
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
            <span>{t("iUnderstandThatIfI")}</span>
          </label>
          {error && <Notice tone="err">{error}</Notice>}
          <div className="flex gap-2">
            <ActionButton type="submit" disabled={busy || !understood || !password}>
              {busy ? t("makingYourKey") : t("continue")}
            </ActionButton>
            <ActionButton variant="ghost" onClick={() => setStep("idle")}>{t("cancel")}</ActionButton>
          </div>
        </form>
      ) : (
        <div className="space-y-3 py-3">
          <p className="text-[13px]">{t("thisIsYourRecoveryPhrase")}</p>
          <div className="rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3.5 py-3 font-mono text-[13px] leading-relaxed select-all">
            {made?.phrase}
          </div>
          <ActionButton size="sm" onClick={copyPhrase}>
            {copied ? t("copied") : t("copyPhrase")}
          </ActionButton>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5" />
            <span>{t("iSavedMyRecoveryPhrase")}</span>
          </label>
          {error && <Notice tone="err">{error}</Notice>}
          <div className="flex gap-2">
            <ActionButton onClick={turnOn} disabled={busy || !saved}>
              {busy ? t("turningOn") : t("turnOnZeroKnowledgeEncryption")}
            </ActionButton>
            <ActionButton
              variant="ghost"
              onClick={() => {
                setStep("idle");
                setMade(null);
                setSaved(false);
              }}
            >{t("cancel")}</ActionButton>
          </div>
        </div>
      )}
    </SettingCard>
  );
}
