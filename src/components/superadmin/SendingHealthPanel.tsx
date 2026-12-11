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
  paused: Pause | null;
}

interface Pause {
  reason: string;
  pausedBy: string;
  pausedAt: string;
  kind: string;
  appeal: { message: string; at: string; by: string } | null;
}

interface Person {
  userId: string;
  email: string;
  paused: Pause;
}

/** Target of the pause / resume form: an organisation or one free account. */
interface Target {
  orgId?: string;
  userId?: string;
  name: string;
  paused: Pause | null;
}

const KIND_LABEL: Record<string, string> = {
  manual: "Paused by staff",
  bounces: "Auto: bounces",
  complaints: "Auto: spam complaints",
  burst: "Auto: sending burst",
  spam: "Auto: spam content",
};

function PauseDetails({ p }: { p: Pause }) {
  return (
    <div className="text-[12.5px] text-[var(--env-muted)] space-y-1">
      <div>
        {p.pausedBy === "automatic" ? "Paused automatically" : `Paused by ${p.pausedBy}`} on {fmtDate(p.pausedAt)}: {p.reason}
      </div>
      {p.appeal && (
        <div className="text-[var(--env-text)]">
          Review requested by {p.appeal.by} on {fmtDate(p.appeal.at)}: &ldquo;{p.appeal.message}&rdquo;
        </div>
      )}
    </div>
  );
}

const pct = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`;

/** Superadmin > Sending health: bounces and complaints per organisation, and pausing. */
export function SendingHealthPanel({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [limits, setLimits] = useState({ bounce: 0.05, complaint: 0.001 });
  const [people, setPeople] = useState<Person[]>([]);
  const [target, setTarget] = useState<Target | null>(null);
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
    setPeople(d.people || []);
    setLimits({ bounce: d.bounceLimit, complaint: d.complaintLimit });
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/sending-health")
      .then((r) => (r.ok ? r.json() : { orgs: [] }))
      .then((d) => {
        if (!active) return;
        setRows(d.orgs || []);
        setPeople(d.people || []);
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
        ...(target.orgId ? { orgId: target.orgId } : { userId: target.userId }),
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
                        <span title={r.paused.reason}>
                          <StateText state="down">{KIND_LABEL[r.paused.kind] || "Paused"}</StateText>
                          {r.paused.appeal && <span className="ml-1.5 text-[12px] text-[var(--env-muted)]">Review asked</span>}
                        </span>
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
                            setTarget({ orgId: r.orgId, name: r.name, paused: r.paused });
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

      {people.length > 0 && (
        <Section title="Paused free and Personal accounts" subtitle="Judged one person at a time, since they share the free domains.">
          <ul className="divide-y divide-[var(--env-card-border)]">
            {people.map((p) => (
              <li key={p.userId} className="py-2.5 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="text-[13px] font-medium">
                    {p.email} <span className="ml-1"><StateText state="down">{KIND_LABEL[p.paused.kind] || "Paused"}</StateText></span>
                  </div>
                  <PauseDetails p={p.paused} />
                </div>
                {canWrite && (
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() => {
                      setTarget({ userId: p.userId, name: p.email, paused: p.paused });
                      setReason("");
                      setError("");
                    }}
                  >
                    Resume sending
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {target && (
        <Section
          title={target.paused ? `Resume sending for ${target.name}` : `Pause sending for ${target.name}`}
          subtitle={
            target.paused
              ? undefined
              : "Stops all outgoing mail for this organisation. Incoming mail still arrives. Owners get an email with your note."
          }
        >
          <div className="space-y-3 max-w-xl">
            {target.paused && <PauseDetails p={target.paused} />}
            <label className="block">
              <span className="block text-[12.5px] font-medium mb-1">Note to the owner (emailed to them and saved in the audit log)</span>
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
