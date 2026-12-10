"use client";

import { useEffect, useState } from "react";
import { SettingCard } from "./SettingsUi";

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

  const secondary =
    "h-9 px-3 rounded-md border text-sm font-medium border-[var(--env-card-border)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50";
  const input =
    "h-9 w-full sm:w-72 rounded-md border px-3 text-sm bg-[var(--env-canvas-bg)] border-[var(--env-card-border)]";
  const label = "block text-[13px] font-medium mb-1";

  if (!info.allowed) {
    return (
      <SettingCard title="Delete account">
        <p className="text-[13px] text-[var(--env-muted)] max-w-[480px]">
          {info.reason === "last_owner"
            ? "You're the only owner of this organisation. To close everything, delete the organisation from Admin > Settings."
            : info.reason === "owner"
              ? "Your mailbox belongs to your organisation. Ask another owner to remove it."
              : "Your mailbox belongs to your organisation. Ask your admin to remove it."}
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
      <SettingCard title="Delete account">
        <div className="space-y-3 max-w-[480px] text-[14px] leading-6">
          <p>
            Your account is switched off and will be deleted on <span className="font-medium">{when(done.purgeAfter)}</span>.
          </p>
          <p className="text-[13px] text-[var(--env-muted)]">
            {done.emailed
              ? "We sent a link to your recovery email in case you change your mind. You can also cancel by signing in before that date."
              : "Changed your mind? Sign in before that date and choose Cancel deletion."}
          </p>
          <a href="/login" className={`${secondary} inline-flex items-center`}>
            Close
          </a>
        </div>
      </SettingCard>
    );
  }

  return (
    <SettingCard
      title="Delete account"
      description={`Permanently delete ${email} with all its mail, contacts, calendars and settings. You have ${info.graceDays} days to change your mind.`}
    >
      {!open ? (
        <div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="h-9 px-3 rounded-md border text-sm font-medium border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
          >
            Delete account
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 max-w-[520px]">
          <ul className="text-[13px] leading-6 text-[var(--env-muted)] list-disc pl-5 space-y-0.5">
            <li>You&apos;ll be signed out everywhere and mail apps stop working right away.</li>
            <li>Mail sent to your address is returned to the sender.</li>
            <li>
              Your address is never given to anyone else, and you can&apos;t sign up for it again.
            </li>
            {info.personalActive && <li>Your Personal plan is cancelled now and won&apos;t renew.</li>}
            {!info.hasRecoveryEmail && (
              <li>You have no recovery email, so to cancel you&apos;ll need to sign in before the date.</li>
            )}
          </ul>
          <div>
            <a href="/api/settings/export" className="text-[13px] font-medium underline">
              Download my mail first
            </a>
          </div>
          <div>
            <label className={label} htmlFor="del-password">Password</label>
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
              <label className={label} htmlFor="del-totp">Authenticator or backup code</label>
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
            <label className={label} htmlFor="del-confirm">
              Type <span className="font-semibold">{email}</span> to confirm
            </label>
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
          {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || confirm.trim().toLowerCase() !== email.toLowerCase() || !password}
              className="h-9 px-4 rounded-md bg-red-600 hover:bg-red-700 text-white text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              {busy ? "Please wait..." : "Delete my account"}
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                setOpen(false);
                setError("");
                setPassword("");
                setTotp("");
                setConfirm("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </SettingCard>
  );
}
