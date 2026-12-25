"use client";

import { useCallback, useEffect, useState } from "react";
import { sendRequest } from "@/lib/client-request";

interface Info {
  allowed: boolean;
  orgName: string;
  graceDays: number;
  has2fa: boolean;
  scheduled: { purgeAfter: string; requestedBy: string; kind: "owner" | "staff" | "plan_ended" } | null;
}

const card = "rounded-2xl bg-[var(--env-card-bg)] text-[var(--env-text)] border border-[var(--env-card-border)] shadow-2xs";
const input =
  "h-9 w-full sm:w-72 rounded-lg border px-3 text-sm bg-[var(--env-canvas-bg)] border-[var(--env-card-border)]";
const secondary =
  "h-9 px-3 rounded-full border text-sm font-medium border-[var(--env-card-border)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50";
const danger =
  "h-9 px-3 rounded-full text-sm font-medium bg-[var(--env-danger-solid)] hover:bg-[var(--env-danger-solid-hover)] text-white cursor-pointer disabled:opacity-50";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

/** Admin > Settings > Delete organisation. Shown to owners only. */
export function AdminDeleteOrgCard() {
  const [info, setInfo] = useState<Info | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [confirm, setConfirm] = useState("");
  const [immediate, setImmediate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/org-deletion").catch(() => null);
    if (r?.ok) setInfo(await r.json());
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/org-deletion")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setInfo(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!info || !info.allowed) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await sendRequest("/api/admin/org-deletion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, totpCode: totp || undefined, confirmName: confirm, immediate }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error || "Something went wrong.");
        return;
      }
      if (d.deletedNow) {
        window.location.href = "/login";
        return;
      }
      setOpen(false);
      setPassword("");
      setTotp("");
      setConfirm("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError("");
    try {
      const r = await sendRequest("/api/admin/org-deletion", { method: "DELETE" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) setError(d.error || "Something went wrong.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const planEnded = info.scheduled?.kind === "plan_ended";
  if (info.scheduled && !planEnded) {
    return (
      <section className={`${card} p-5 border-[var(--env-danger)]/30`}>
        <h2 className="text-[15px] font-semibold">This organisation will be deleted on {formatDate(info.scheduled.purgeAfter)}</h2>
        <p className="mt-1 text-[13px] text-[var(--env-muted)] max-w-[560px]">
          Sending is off. Incoming mail still arrives, and everyone can still sign in and export their mail until then.
          {info.scheduled.kind === "staff" ? " Zinq Mail support scheduled this. Contact support@zinqmail.com with questions." : ""}
        </p>
        {info.scheduled.kind === "owner" && (
          <button type="button" className={`${secondary} mt-3`} disabled={busy} onClick={cancel}>
            Cancel deletion
          </button>
        )}
        {error && <p className="mt-2 text-[13px] text-[var(--env-danger)]">{error}</p>}
      </section>
    );
  }

  return (
    <section className={`${card} p-5`}>
      {planEnded && info.scheduled && (
        <div className="mb-4 pb-4 border-b border-[var(--env-card-border)]">
          <h2 className="text-[15px] font-semibold">Your data will be erased on {formatDate(info.scheduled.purgeAfter)}</h2>
          <p className="mt-1 text-[13px] text-[var(--env-muted)] max-w-[560px]">
            Your paid plan has ended. Choose a plan in Billing before then to keep everything, or export what you need.
            Incoming mail still arrives until that day.
          </p>
        </div>
      )}
      <h2 className="text-[15px] font-semibold">Delete organisation</h2>
      <p className="mt-1 text-[13px] text-[var(--env-muted)] max-w-[560px]">
        Permanently deletes every mailbox, message and domain in {info.orgName}, and cancels your subscription right away.
        Export what you need first.
      </p>
      {!open ? (
        <button type="button" className={`${secondary} mt-3`} onClick={() => setOpen(true)}>
          Delete organisation…
        </button>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label className="block text-[13px] font-medium mb-1" htmlFor="del-org-name">
              Type <span className="font-semibold">{info.orgName}</span> to confirm
            </label>
            <input id="del-org-name" className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1" htmlFor="del-org-pw">
              Your password
            </label>
            <input id="del-org-pw" type="password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </div>
          {info.has2fa && (
            <div>
              <label className="block text-[13px] font-medium mb-1" htmlFor="del-org-2fa">
                2FA code
              </label>
              <input id="del-org-2fa" inputMode="numeric" className={input} value={totp} onChange={(e) => setTotp(e.target.value)} autoComplete="one-time-code" />
            </div>
          )}
          <label className="flex items-start gap-2 text-[13px] text-[var(--env-ink)] cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              className="mt-0.5 rounded border-[var(--env-card-border)]"
              checked={!immediate}
              onChange={(e) => setImmediate(!e.target.checked)}
            />
            <span>Keep my data for {info.graceDays} days so I can export it first (sending stops now)</span>
          </label>
          {error && <p className="text-[13px] text-[var(--env-danger)]">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              className={danger}
              disabled={busy || !password || confirm.trim().toLowerCase() !== info.orgName.trim().toLowerCase()}
            >
              {immediate ? "Delete organisation" : "Schedule deletion"}
            </button>
            <button type="button" className={secondary} onClick={() => { setOpen(false); setError(""); }}>
              Keep it
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
