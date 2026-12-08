"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, CheckCircle2, AlertTriangle } from "lucide-react";

interface DeliverabilityData {
  summary: {
    totalSent: number;
    queuedPending: number;
    queuedDelivered: number;
    queuedFailed: number;
    suppressedCount: number;
  };
  domains: Array<{
    id: string;
    domain: string;
    verified: number;
    spf_ok: number;
    dkim_ok: number;
    dmarc_ok: number;
    mx_ok: number;
  }>;
  recentQueue: Array<{
    id: string;
    from_email: string;
    recipient: string;
    subject: string;
    status: string;
    attempts: number;
    max_attempts: number;
    last_error: string;
    last_smtp_code: number;
    next_attempt_at: string;
    created_at: string;
  }>;
}

export function DeliverabilityPanel() {
  const [data, setData] = useState<DeliverabilityData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/deliverability");
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Deliverability report unavailable");
        setData(null);
        return;
      }
      setData(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/deliverability")
      .then(async (res) => ({ ok: res.ok, json: await res.json() }))
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok) {
          setError(json.error || "Deliverability report unavailable");
          setData(null);
        } else {
          setData(json);
        }
      })
      .catch(() => {
        if (active) setError("Deliverability report unavailable");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-[#E6E8E1] dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 text-xs text-zinc-500">
        Loading deliverability metrics...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-[#E6E8E1] dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 text-xs text-zinc-600 dark:text-zinc-300">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const cards = [
    { label: "Total Sent", value: data.summary.totalSent },
    { label: "Queued / Retrying", value: data.summary.queuedPending },
    { label: "Queue Delivered", value: data.summary.queuedDelivered },
    { label: "Failed / Bounced", value: data.summary.queuedFailed },
  ];

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E8E1] dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-2xl border border-[#E6E8E1] dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4"
          >
            <div className="text-[11px] font-medium text-zinc-500">{c.label}</div>
            <div className="text-2xl font-bold mt-1">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-[#E6E8E1] dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-[#E6E8E1] dark:border-zinc-800 text-xs font-semibold">
          Domain Authentication Health
        </div>
        {data.domains.length === 0 ? (
          <div className="p-5 text-xs text-zinc-500">No domains configured yet.</div>
        ) : (
          <div className="divide-y divide-[#E6E8E1] dark:divide-zinc-800">
            {data.domains.map((d) => (
              <div key={d.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono font-medium">{d.domain}</span>
                <div className="flex items-center gap-2">
                  {(
                    [
                      ["SPF", d.spf_ok],
                      ["DKIM", d.dkim_ok],
                      ["DMARC", d.dmarc_ok],
                      ["MX", d.mx_ok],
                    ] as const
                  ).map(([label, ok]) => (
                    <span
                      key={label}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        ok
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-[#E6E8E1] dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-[#E6E8E1] dark:border-zinc-800 text-xs font-semibold">
          Recent Outbound Queue &amp; Retries ({data.recentQueue.length})
        </div>
        {data.recentQueue.length === 0 ? (
          <div className="p-5 text-xs text-zinc-500">
            No queued or retried deliveries recorded.
          </div>
        ) : (
          <div className="divide-y divide-[#E6E8E1] dark:divide-zinc-800">
            {data.recentQueue.map((q) => (
              <div key={q.id} className="px-5 py-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium truncate">
                    {q.from_email} → {q.recipient}
                  </span>
                  <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-mono">
                    {q.status} ({q.attempts}/{q.max_attempts})
                  </span>
                </div>
                <div className="text-zinc-500 truncate">{q.subject}</div>
                {q.last_error && (
                  <div className="text-[11px] text-red-600 dark:text-red-400 font-mono truncate">
                    {q.last_smtp_code ? `[${q.last_smtp_code}] ` : ""}
                    {q.last_error}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
