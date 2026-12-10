"use client";

import { useCallback, useEffect, useState } from "react";
import { Empty, ErrorText, Section, StateText, btnDanger, btnPrimary, btnSecondary, cardCls, fmtDate, inputCls, postJson } from "./ui";

interface Row {
  orgId: string;
  name: string;
  sent: number;
  bounced: number;
  complained: number;
  bounceRate: number;
  complaintRate: number;
  flagged: boolean;
  paused: { reason: string; pausedBy: string; pausedAt: string } | null;
}

const pct = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`;

/** Superadmin > Sending health: bounces and complaints per organisation, and pausing. */
export function SendingHealthPanel({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [limits, setLimits] = useState({ bounce: 0.05, complaint: 0.001 });
  const [target, setTarget] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/superadmin/sending-health").catch(() => null);
    if (!r?.ok) {
      setRows([]);
      return;
    }
    const d = await r.json();
    setRows(d.orgs || []);
    setLimits({ bounce: d.bounceLimit, complaint: d.complaintLimit });
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/sending-health")
      .then((r) => (r.ok ? r.json() : { orgs: [] }))
      .then((d) => {
        if (!active) return;
        setRows(d.orgs || []);
        if (d.bounceLimit) setLimits({ bounce: d.bounceLimit, complaint: d.complaintLimit });
      })
      .catch(() => active && setRows([]));
    return () => {
      active = false;
    };
  }, []);

  async function submit() {
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await postJson("/api/superadmin/sending-health", {
        orgId: target.orgId,
        paused: !target.paused,
        reason,
        confirm: true,
      });
      if (!ok) {
        setError(String(data.error || "Something went wrong."));
        return;
      }
      setTarget(null);
      setReason("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!rows) return <div className={`${cardCls} h-40 animate-pulse`} />;

  return (
    <div className="space-y-4">
      <Section
        title="Last 7 days"
        subtitle={`Flagged above ${pct(limits.bounce, 0)} bounces or ${pct(limits.complaint)} spam complaints. Mailbox providers start blocking around these levels.`}
      >
        {rows.length === 0 ? (
          <Empty>No organisation has sent mail in the last 7 days.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="text-left text-[var(--env-muted)]">
                  <th className="font-medium py-1.5">Organisation</th>
                  <th className="font-medium py-1.5 text-right">Sent</th>
                  <th className="font-medium py-1.5 text-right">Bounced</th>
                  <th className="font-medium py-1.5 text-right">Complaints</th>
                  <th className="font-medium py-1.5 pl-4">Status</th>
                  {canWrite && <th className="py-1.5" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--env-card-border)]">
                {rows.map((r) => (
                  <tr key={r.orgId}>
                    <td className="py-2.5 font-medium max-w-[220px] truncate">{r.name}</td>
                    <td className="py-2.5 text-right">{r.sent}</td>
                    <td className="py-2.5 text-right">
                      {r.bounced} <span className="text-[var(--env-muted)]">({pct(r.bounceRate)})</span>
                    </td>
                    <td className="py-2.5 text-right">
                      {r.complained} <span className="text-[var(--env-muted)]">({pct(r.complaintRate, 2)})</span>
                    </td>
                    <td className="py-2.5 pl-4">
                      {r.paused ? (
                        <StateText state="down">Paused</StateText>
                      ) : r.flagged ? (
                        <StateText state="warn">Needs a look</StateText>
                      ) : (
                        <StateText state="ok">Healthy</StateText>
                      )}
                    </td>
                    {canWrite && (
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          className={btnSecondary}
                          onClick={() => {
                            setTarget(r);
                            setReason("");
                            setError("");
                          }}
                        >
                          {r.paused ? "Resume sending" : "Pause sending"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {target && (
        <Section
          title={target.paused ? `Resume sending for ${target.name}` : `Pause sending for ${target.name}`}
          subtitle={
            target.paused
              ? `Paused by ${target.paused.pausedBy} on ${fmtDate(target.paused.pausedAt)}: ${target.paused.reason}`
              : "Stops all outgoing mail for this organisation. Incoming mail still arrives. Owners get an email."
          }
        >
          <div className="space-y-3 max-w-xl">
            <label className="block">
              <span className="block text-[12.5px] font-medium mb-1">Reason (saved in the audit log)</span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={`${inputCls} w-full h-auto py-2`} />
            </label>
            <ErrorText>{error}</ErrorText>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || reason.trim().length < 5}
                className={target.paused ? btnPrimary : btnDanger}
                onClick={submit}
              >
                {busy ? "Working..." : target.paused ? "Resume sending" : "Pause sending"}
              </button>
              <button type="button" className={btnSecondary} onClick={() => setTarget(null)}>
                Cancel
              </button>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}
