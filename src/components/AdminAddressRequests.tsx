"use client";

import { useEffect, useState } from "react";
import { sendRequest } from "@/lib/client-request";

interface Req {
  id: string;
  user_email: string;
  address: string;
  reason: string;
  status: "pending" | "approved" | "declined";
  created_at: string;
}

const card = "rounded-2xl bg-[var(--env-card-bg)] text-[var(--env-text)] border border-[var(--env-card-border)]";
const btn =
  "inline-flex h-8 items-center justify-center rounded-full px-3.5 text-[13px] font-medium transition cursor-pointer disabled:opacity-50";

/** Admin > Shared addresses: addresses people in the organisation have asked for. */
export function AdminAddressRequests({ onApproved }: { onApproved?: () => void }) {
  const [rows, setRows] = useState<Req[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/address-requests")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setRows(d.requests || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const pending = rows.filter((r) => r.status === "pending");
  if (pending.length === 0) return null;

  async function decide(id: string, action: "approve" | "decline") {
    setBusy(id);
    setError("");
    const res = await sendRequest("/api/admin/address-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setError(data?.error || "Could not save that decision.");
      return;
    }
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status: data.request.status } : r)));
    if (action === "approve") onApproved?.();
  }

  return (
    <section aria-labelledby="address-requests-heading" className={`${card} overflow-hidden`}>
      <div className="px-5 pt-4 pb-3">
        <h2 id="address-requests-heading" className="text-[15px] font-semibold">
          Requests from your team
        </h2>
        <p className="mt-0.5 text-[13px] text-[var(--env-muted)]">
          Approving creates the address and delivers it to the person who asked.
        </p>
        {error && <p className="mt-2 text-[13px] text-[#C0262D] dark:text-[#F87171]">{error}</p>}
      </div>
      <ul className="divide-y divide-[var(--env-border-subtle)] border-t border-[var(--env-border-subtle)]">
        {pending.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium">{r.address}</div>
              <div className="truncate text-xs text-[var(--env-muted)]">
                Asked by {r.user_email}
                {r.reason ? ` · ${r.reason}` : ""}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => void decide(r.id, "decline")}
                className={`${btn} border border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]`}
              >
                Decline
              </button>
              <button type="button" disabled={busy === r.id} onClick={() => void decide(r.id, "approve")} className={`${btn} sl-btn-primary`}>
                Approve
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
