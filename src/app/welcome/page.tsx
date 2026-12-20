"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download } from "lucide-react";

const STORAGE_KEY = "zinq_new_recovery_phrase";

function noopSubscribe(): () => void {
  return () => {};
}

function readPhrase(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

/**
 * Shown once, right after a free sign-up: the 12-word recovery phrase.
 * The server keeps only a hash, so this is the only time it can be seen.
 */
export default function WelcomeRecoveryPhrasePage() {
  const router = useRouter();
  // Read on the client only; the server render has no session storage.
  const phrase = useSyncExternalStore(noopSubscribe, readPhrase, () => "");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Nothing to show (page reloaded or opened directly): go to the inbox.
    if (!readPhrase()) router.replace("/");
  }, [phrase, router]);

  if (!phrase) return null;
  const words = phrase.split(" ");

  function finish() {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* nothing to clean up */
    }
    router.replace("/");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(phrase);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the words are on screen */
    }
  }

  function download() {
    const text = `Zinq Mail recovery phrase\n\n${phrase}\n\nKeep this somewhere safe and private. Anyone with these words can reset your password.\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "zinq-recovery-phrase.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-[var(--env-canvas-bg)] text-[var(--env-text)] py-10 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt="Zinq Mail" className="h-6 w-auto" />
        <div className="rounded-3xl bg-[var(--env-card-bg)] sl-shadow-soft p-6 sm:p-8 space-y-5">
          <div>
            <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">Save your recovery phrase</h1>
            <p className="text-[13px] text-[var(--env-muted)] mt-1">
              If you forget your password, these 12 words are the only way back into your account until you add a recovery email. We can&apos;t show them again.
            </p>
          </div>

          <ol className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {words.map((w, i) => (
              <li
                key={i}
                className="flex items-baseline gap-2 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3 py-2 text-[14px]"
              >
                <span className="text-[12px] text-[var(--env-muted)] tabular-nums w-4 text-right">{i + 1}</span>
                <span className="font-mono text-[var(--env-text)]">{w}</span>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copy}
              className="h-9 px-3 rounded-full border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-sm font-medium text-[var(--env-text)] hover:bg-[var(--env-row-hover)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              onClick={download}
              className="h-9 px-3 rounded-full border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-sm font-medium text-[var(--env-text)] hover:bg-[var(--env-row-hover)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={15} />
              Download as text file
            </button>
          </div>

          <label className="flex items-start gap-2.5 text-[13px] text-[var(--env-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={saved}
              onChange={(e) => setSaved(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--env-accent)]"
            />
            I&apos;ve saved these words somewhere safe, like a password manager or on paper.
          </label>

          <button
            type="button"
            disabled={!saved}
            onClick={finish}
            className="w-full h-9 rounded-full sl-btn-primary font-medium text-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Go to my inbox
          </button>
          <p className="text-[12.5px] text-[var(--env-muted)]">
            You can add a recovery email or make a new phrase any time in Settings, Security.
          </p>
        </div>
      </div>
    </div>
  );
}
