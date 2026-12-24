"use client";

import { useCallback, useEffect, useState } from "react";
import { ErrorText, btnDanger, btnSecondary, fmtDate, inputCls, postJson } from "./ui";

interface Deletion {
  org_id: string;
  status: string;
  purge_after: string;
  requested_by: string;
  requested_kind: string;
}

/** Delete organisation, inside the superadmin organisation drawer. Platform owners only. */
export function OrgDeleteSection({ orgId, orgName, onChanged }: { orgId: string; orgName: string; onChanged?: () => void }) {
  const [scheduled, setScheduled] = useState<Deletion | null>(null);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/superadmin/org-deletion").catch(() => null);
    if (!r?.ok) return;
    const rows = ((await r.json()).deletions || []) as Deletion[];
    setScheduled(rows.find((d) => d.org_id === orgId && d.status === "scheduled") || null);
  }, [orgId]);

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/org-deletion")
      .then((r) => (r.ok ? r.json() : { deletions: [] }))
      .then((d) => {
        if (!active) return;
        const rows = (d.deletions || []) as Deletion[];
        setScheduled(rows.find((x) => x.org_id === orgId && x.status === "scheduled") || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [orgId]);

  async function submit(method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await postJson(
        "/api/superadmin/org-deletion",
        method === "POST" ? { orgId, confirmName: confirm, reason } : { orgId, reason },
        method
      );
      if (!ok) {
        setError(String(data.error || "Something went wrong."));
        return;
      }
      setOpen(false);
      setConfirm("");
      setReason("");
      await load();
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-5 border-t border-[var(--env-card-border)] space-y-2.5">
      <h3 className="text-[14px] font-semibold">Delete organisation</h3>
      {scheduled ? (
        <>
          <p className="text-[12.5px] text-[var(--env-muted)]">
            Will be deleted on {fmtDate(scheduled.purge_after)}. Asked by {scheduled.requested_by}
            {scheduled.requested_kind === "owner" ? " (their owner)" : scheduled.requested_kind === "plan_ended" ? " (paid plan ended)" : ""}.
          </p>
          {!open ? (
            <button type="button" className={btnSecondary} onClick={() => setOpen(true)}>
              Cancel deletion
            </button>
          ) : (
            <div className="space-y-2">
              <input value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} w-full`} placeholder="Reason" aria-label="Reason" />
              <ErrorText>{error}</ErrorText>
              <div className="flex gap-2">
                <button type="button" className={btnSecondary} disabled={busy || reason.trim().length < 5} onClick={() => submit("DELETE")}>
                  Cancel deletion
                </button>
                <button type="button" className={btnSecondary} onClick={() => setOpen(false)}>
                  Back
                </button>
              </div>
            </div>
          )}
        </>
      ) : !open ? (
        <>
          <p className="text-[12.5px] text-[var(--env-muted)]">
            Cancels their subscription and stops sending now. Everything is removed after 30 days. Owners are emailed.
          </p>
          <button type="button" className={btnSecondary} onClick={() => setOpen(true)}>
            Delete organisation…
          </button>
        </>
      ) : (
        <div className="space-y-2">
          <label className="block">
            <span className="block text-[12.5px] font-medium mb-1">Type {orgName} to confirm</span>
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className={`${inputCls} w-full`} autoComplete="off" />
          </label>
          <label className="block">
            <span className="block text-[12.5px] font-medium mb-1">Reason (saved in the audit log)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} w-full`} />
          </label>
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <button
              type="button"
              className={btnDanger}
              disabled={busy || reason.trim().length < 5 || confirm.trim().toLowerCase() !== orgName.trim().toLowerCase()}
              onClick={() => submit("POST")}
            >
              Delete organisation
            </button>
            <button type="button" className={btnSecondary} onClick={() => setOpen(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
