"use client";

import { useCallback, useEffect, useState } from "react";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface Row {
  id: string;
  access: "read" | "send";
  owner: { email: string; name: string };
  delegate: { email: string; name: string };
}

const card = "rounded-2xl bg-[var(--env-card-bg)] text-[var(--env-text)] border border-[var(--env-card-border)] shadow-2xs";

/** Admin > Mailboxes: who can open whose mailbox. Admins can remove any of them. */
export function AdminDelegationsPanel() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/delegations").catch(() => null);
    if (r?.ok) setRows((await r.json()).delegations || []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/delegations")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setRows(d.delegations || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!rows || rows.length === 0) return null;

  async function remove(id: string) {
    setBusy(id);
    try {
      const res = await sendRequest(`/api/admin/delegations?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (await requestFailed(res, "Could not remove the access. Please try again.")) return;
      await load();
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={`${card} p-5`}>
      <h2 className="text-[15px] font-semibold">Mailbox access</h2>
      <p className="mt-0.5 text-[13px] text-[var(--env-muted)]">
        People who can open someone else&apos;s mailbox. Users share their own mailbox in Settings.
      </p>
      <div className="mt-3 divide-y divide-[var(--env-card-border)]">
        {rows.map((r) => (
          <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <div className="min-w-0">
              <span className="font-medium">{r.delegate.email}</span>
              <span className="text-[var(--env-muted)]">
                {r.access === "send" ? " can read and send as " : " can read "}
              </span>
              <span className="font-medium">{r.owner.email}</span>
            </div>
            <button
              type="button"
              disabled={busy === r.id}
              onClick={() => remove(r.id)}
              className="h-8 px-3 rounded-full border text-[13px] font-medium border-[var(--env-card-border)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
