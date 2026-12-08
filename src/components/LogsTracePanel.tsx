"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, RefreshCw, Search } from "lucide-react";

interface TraceRow {
  id: string;
  direction: "outbound" | "inbound";
  fromEmail: string;
  recipient: string;
  subject: string;
  status: string;
  attempts: number;
  smtpCode: number;
  error: string;
  createdAt: string;
}

interface AuditRow {
  id: string;
  actorEmail: string;
  action: string;
  target: string;
  metadata: Record<string, unknown>;
  ip: string;
  createdAt: string;
}

function fmtWhen(iso: string): string {
  const ts = new Date(iso.endsWith("Z") ? iso : `${iso.replace(" ", "T")}Z`).getTime();
  if (Number.isNaN(ts)) return iso;
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function LogsTracePanel() {
  const [subTab, setSubTab] = useState<"trace" | "audit">("trace");
  const [traceQuery, setTraceQuery] = useState("");
  const [traceStatus, setTraceStatus] = useState<"all" | "sent" | "pending" | "failed" | "received">("all");
  const [traces, setTraces] = useState<TraceRow[]>([]);
  const [retentionDays, setRetentionDays] = useState<number>(30);
  const [loadingTrace, setLoadingTrace] = useState(false);

  const [auditQuery, setAuditQuery] = useState("");
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const refreshTraces = useCallback(async () => {
    setLoadingTrace(true);
    try {
      const params = new URLSearchParams();
      if (traceQuery.trim()) params.set("q", traceQuery.trim());
      if (traceStatus !== "all") params.set("status", traceStatus);
      const res = await fetch(`/api/admin/message-trace?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setTraces(data.traces || []);
        if (typeof data.retentionDays === "number") setRetentionDays(data.retentionDays);
      }
    } finally {
      setLoadingTrace(false);
    }
  }, [traceQuery, traceStatus]);

  const refreshAudit = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const params = new URLSearchParams();
      if (auditQuery.trim()) params.set("q", auditQuery.trim());
      const res = await fetch(`/api/admin/audit-logs?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
      }
    } finally {
      setLoadingAudit(false);
    }
  }, [auditQuery]);

  useEffect(() => {
    let cancelled = false;
    if (subTab === "trace") {
      const params = new URLSearchParams();
      if (traceQuery.trim()) params.set("q", traceQuery.trim());
      if (traceStatus !== "all") params.set("status", traceStatus);
      fetch(`/api/admin/message-trace?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data) {
            setTraces(data.traces || []);
            if (typeof data.retentionDays === "number") setRetentionDays(data.retentionDays);
          }
        })
        .catch(() => {});
    } else {
      const params = new URLSearchParams();
      if (auditQuery.trim()) params.set("q", auditQuery.trim());
      fetch(`/api/admin/audit-logs?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data) setLogs(data.logs || []);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [subTab, traceQuery, traceStatus, auditQuery]);

  const card =
    "rounded-[16px] bg-white dark:bg-[#14191F] border border-[#E3E6DE] dark:border-[#262E38]";
  const inputCls =
    "w-full h-9 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] bg-[#F7F7F4] dark:bg-[#0D1014] px-3 text-[13px] outline-none focus:border-[#E8693A]";

  return (
    <div className="space-y-4">
      <div className="inline-flex p-1 rounded-[12px] bg-[#F1F2EC] dark:bg-[#14191F] border border-[#E3E6DE] dark:border-[#262E38] text-[13px]">
        <button
          type="button"
          onClick={() => setSubTab("trace")}
          className={`h-8 px-3.5 rounded-[9px] font-medium transition cursor-pointer ${
            subTab === "trace" ? "bg-white dark:bg-[#1B222B] shadow-sm" : "text-[#5A6370] dark:text-[#9AA3AE]"
          }`}
        >
          Message trace
        </button>
        <button
          type="button"
          onClick={() => setSubTab("audit")}
          className={`h-8 px-3.5 rounded-[9px] font-medium transition cursor-pointer ${
            subTab === "audit" ? "bg-white dark:bg-[#1B222B] shadow-sm" : "text-[#5A6370] dark:text-[#9AA3AE]"
          }`}
        >
          Admin audit log
        </button>
      </div>

      {subTab === "trace" ? (
        <div className={card}>
          <div className="p-3 flex flex-wrap items-center gap-2 border-b border-[#EEF0E9] dark:border-[#262E38]">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9AA3AE]" />
              <input
                value={traceQuery}
                onChange={(e) => setTraceQuery(e.target.value)}
                placeholder="Search sender, recipient, or subject"
                className={`${inputCls} pl-9`}
              />
            </div>
            <div className="inline-flex p-0.5 rounded-[10px] bg-[#F1F2EC] dark:bg-[#0D1014] text-[12px]">
              {(["all", "sent", "pending", "failed", "received"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTraceStatus(st)}
                  className={`h-8 px-2.5 rounded-lg capitalize font-medium transition cursor-pointer ${
                    traceStatus === st ? "bg-white dark:bg-[#1B222B] shadow-sm" : "text-[#5A6370] dark:text-[#9AA3AE]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void refreshTraces()}
              className="h-9 px-3 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#F7F7F4] dark:hover:bg-[#1B222B] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingTrace ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <span className="text-[11.5px] text-[#5A6370] dark:text-[#9AA3AE] px-1">
              Last {retentionDays} days
            </span>
          </div>

          {traces.length === 0 ? (
            <div className="p-10 text-center text-[13px] text-[#5A6370] dark:text-[#9AA3AE]">
              {loadingTrace ? "Searching message logs..." : "No matching message events found."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="text-[11px] uppercase tracking-[0.06em] text-[#5A6370] dark:text-[#9AA3AE]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Direction</th>
                    <th className="px-3 py-3 font-semibold">From / To</th>
                    <th className="px-3 py-3 font-semibold">Subject</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0E9] dark:divide-[#262E38]">
                  {traces.map((t) => (
                    <tr key={t.id} className="hover:bg-[#FAFAF7] dark:hover:bg-[#1B222B]/60">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          {t.direction === "outbound" ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#E8693A]" />
                          ) : (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-[#1F7A4C]" />
                          )}
                          {t.direction === "outbound" ? "Outbound" : "Inbound"}
                        </span>
                      </td>
                      <td className="px-3 py-3 max-w-[240px]">
                        <div className="truncate font-medium">{t.fromEmail}</div>
                        <div className="truncate text-[#5A6370] dark:text-[#9AA3AE]">
                          → {t.recipient}
                        </div>
                      </td>
                      <td className="px-3 py-3 max-w-[260px]">
                        <div className="truncate">{t.subject || "(No subject)"}</div>
                        {t.error && (
                          <div className="truncate text-[11.5px] text-[#C0262D]" title={t.error}>
                            {t.smtpCode ? `${t.smtpCode}: ` : ""}{t.error}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium capitalize ${
                            t.status === "sent" || t.status === "received"
                              ? "bg-[#1F7A4C]/12 text-[#1F7A4C] dark:text-[#57C98A]"
                              : t.status === "failed" || t.status === "spam"
                              ? "bg-[#C0262D]/12 text-[#C0262D]"
                              : "bg-[#A15C07]/12 text-[#A15C07]"
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-[#5A6370] dark:text-[#9AA3AE]">
                        {fmtWhen(t.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className={card}>
          <div className="p-3 flex flex-wrap items-center gap-2 border-b border-[#EEF0E9] dark:border-[#262E38]">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9AA3AE]" />
              <input
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Search by admin, action, or target"
                className={`${inputCls} pl-9`}
              />
            </div>
            <button
              type="button"
              onClick={() => void refreshAudit()}
              className="h-9 px-3 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#F7F7F4] dark:hover:bg-[#1B222B] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {logs.length === 0 ? (
            <div className="p-10 text-center text-[13px] text-[#5A6370] dark:text-[#9AA3AE]">
              {loadingAudit ? "Loading audit events..." : "No admin audit events recorded yet."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="text-[11px] uppercase tracking-[0.06em] text-[#5A6370] dark:text-[#9AA3AE]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Action</th>
                    <th className="px-3 py-3 font-semibold">Target</th>
                    <th className="px-3 py-3 font-semibold">Admin</th>
                    <th className="px-3 py-3 font-semibold">IP</th>
                    <th className="px-4 py-3 font-semibold text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0E9] dark:divide-[#262E38]">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#FAFAF7] dark:hover:bg-[#1B222B]/60">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md bg-[#F1F2EC] dark:bg-[#1B222B] font-mono text-[11.5px]">
                          {l.action}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-medium max-w-[240px] truncate">{l.target || "—"}</td>
                      <td className="px-3 py-3 text-[#5A6370] dark:text-[#9AA3AE]">{l.actorEmail || "System"}</td>
                      <td className="px-3 py-3 text-[#5A6370] dark:text-[#9AA3AE] font-mono text-[11.5px]">{l.ip || "—"}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-[#5A6370] dark:text-[#9AA3AE]">
                        {fmtWhen(l.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
