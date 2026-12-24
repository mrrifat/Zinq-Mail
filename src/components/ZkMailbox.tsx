"use client";

import { useCallback, useEffect, useState } from "react";
import type { PrivateKey } from "openpgp";
import { Lock } from "lucide-react";
import type { MessageDetail } from "@/lib/types";
import {
  type ZkStatus,
  loadOpenedKey,
  lockKeyWith,
  normalizePhrase,
  openLockedKey,
  openPayload,
  openSealedAttachment,
  rememberOpenedKey,
} from "@/lib/crypto/zk-client";
import { ActionButton, Notice, fieldClass, fieldLabelClass } from "./settings/SettingsUi";

export type ZkState = "loading" | "off" | "locked" | "open";

/** Zero-knowledge status for the signed-in mailbox, and its opened key. */
export function useZkMailbox(userId: string) {
  const [status, setStatus] = useState<ZkStatus | null>(null);
  const [key, setKey] = useState<PrivateKey | null>(null);
  const [state, setState] = useState<ZkState>("loading");

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await fetch("/api/zk", { cache: "no-store" }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as ZkStatus | null;
      if (!active) return;
      if (!data?.enabled) {
        setState("off");
        return;
      }
      setStatus(data);
      const opened = await loadOpenedKey(userId);
      if (!active) return;
      setKey(opened);
      setState(opened ? "open" : "locked");
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  const onOpened = useCallback((k: PrivateKey) => {
    setKey(k);
    setState("open");
  }, []);

  return { state, status, key, onOpened };
}

type Detail = { message: MessageDetail; thread: MessageDetail[] };

async function openOne(key: PrivateKey | null, m: MessageDetail): Promise<MessageDetail> {
  if (!m.zk_payload) return m;
  const body = key ? await openPayload(key, m.zk_payload) : null;
  if (!body) return { ...m, zk_locked: true };
  return { ...m, text_body: body.text, html_body: body.html, zk_locked: false };
}

/** Opens sealed bodies and attachments of an opened email in this browser. */
export async function openZkDetail<T extends Detail>(key: PrivateKey | null, detail: T): Promise<T> {
  const hasSealed =
    Boolean(detail.message.zk_payload) ||
    detail.thread.some((t) => t.zk_payload) ||
    detail.message.attachments?.some((a) => a.sealed);
  if (!hasSealed) return detail;
  const message = await openOne(key, detail.message);
  if (key && message.attachments?.length) {
    message.attachments = await Promise.all(
      message.attachments.map(async (a) =>
        a.sealed && !a.url ? { ...a, url: (await openSealedAttachment(key, a.id, a.content_type)) || undefined } : a
      )
    );
  }
  const thread = await Promise.all(detail.thread.map((t) => openOne(key, t)));
  return { ...detail, message, thread };
}

/**
 * Asks for the password once per sign-in. If the password changed since the
 * key was locked, the old password or the recovery phrase opens it once and
 * the key is locked again with the current password.
 */
export function ZkUnlockDialog({
  userId,
  status,
  onOpened,
}: {
  userId: string;
  status: ZkStatus;
  onOpened: (key: PrivateKey) => void;
}) {
  const [password, setPassword] = useState("");
  const [fallback, setFallback] = useState("");
  const [needFallback, setNeedFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!status.privateKeyPassword || !status.privateKeyPhrase) return;
    setBusy(true);
    setError("");
    try {
      if (!needFallback) {
        const key = await openLockedKey(status.privateKeyPassword, password);
        if (key) {
          await rememberOpenedKey(userId, key);
          onOpened(key);
          return;
        }
        setNeedFallback(true);
        setError(
          "That password doesn't open your encrypted mail. If you changed your password, enter your old password or your recovery phrase below."
        );
        return;
      }
      const key =
        (await openLockedKey(status.privateKeyPassword, fallback)) ||
        (await openLockedKey(status.privateKeyPhrase, normalizePhrase(fallback)));
      if (!key) {
        setError("That old password or recovery phrase doesn't open your encrypted mail.");
        return;
      }
      // Lock it again with the current password; the server checks it is the account's.
      const res = await fetch("/api/zk", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, privateKeyPassword: await lockKeyWith(key, password) }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Could not save. Check your current password and try again.");
        return;
      }
      await rememberOpenedKey(userId, key);
      onOpened(key);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="zinq-modal fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="zk-unlock-title">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl bg-[var(--env-card-bg)] text-[var(--env-text)] p-6 space-y-4 sl-shadow-float"
      >
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-[var(--env-muted)]" strokeWidth={1.75} />
          <h2 id="zk-unlock-title" className="text-[15px] font-semibold">
            Unlock your mail
          </h2>
        </div>
        <p className="text-[13px] text-[var(--env-muted)]">
          Your mail is encrypted with zero-knowledge encryption. Enter your password to open it in this browser.
        </p>
        <div>
          <label htmlFor="zk-password" className={fieldLabelClass}>
            Password
          </label>
          <input
            id="zk-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${fieldClass} w-full`}
          />
        </div>
        {needFallback && (
          <div>
            <label htmlFor="zk-fallback" className={fieldLabelClass}>
              Old password or recovery phrase
            </label>
            <input
              id="zk-fallback"
              type="password"
              autoComplete="off"
              required
              value={fallback}
              onChange={(e) => setFallback(e.target.value)}
              className={`${fieldClass} w-full`}
            />
          </div>
        )}
        {error && <Notice tone="err">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <ActionButton type="submit" variant="primary" disabled={busy}>
            {busy ? "Unlocking…" : "Unlock"}
          </ActionButton>
        </div>
      </form>
    </div>
  );
}
