"use client";

import { useTranslations } from "next-intl";
import { showNumericDay } from "@/lib/date-display";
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
  return showNumericDay(new Date(ts));
}

export function LogsTracePanel() {
  const tr = useTranslations("admin");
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
    "rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] ";
  const inputCls =
    "w-full h-9 rounded-xl border border-[var(--env-card-border)] bg-[var(--sl-muted)] px-3 text-[13px] outline-none focus:border-[var(--env-accent)]";

  return (
    <div className="space-y-4">
      <div className="inline-flex p-1 rounded-full bg-[var(--sl-muted)] border border-[var(--env-card-border)] text-[13px]">
        <button
          type="button"
          onClick={() => setSubTab("trace")}
          className={`h-8 px-3.5 rounded-full font-medium transition cursor-pointer ${
            subTab === "trace" ? "bg-[var(--env-card-bg)] shadow-sm" : "text-[var(--env-muted)] "
          }`}
        >{tr("messageTrace")}</button>
        <button
          type="button"
          onClick={() => setSubTab("audit")}
          className={`h-8 px-3.5 rounded-full font-medium transition cursor-pointer ${
            subTab === "audit" ? "bg-[var(--env-card-bg)] shadow-sm" : "text-[var(--env-muted)] "
          }`}
        >{tr("adminAuditLog")}</button>
      </div>

      {subTab === "trace" ? (
        <div className={card}>
          <div className="p-3 flex flex-wrap items-center gap-2 border-b border-[var(--env-border-subtle)]">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--env-muted)]" />
              <input
                value={traceQuery}
                onChange={(e) => setTraceQuery(e.target.value)}
                placeholder={tr("searchSenderRecipientOrSubject")}
                className={`${inputCls} pl-9`}
              />
            </div>
            <div className="inline-flex p-0.5 rounded-full bg-[var(--sl-muted)] text-[12px]">
              {(["all", "sent", "pending", "failed", "received"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTraceStatus(st)}
                  className={`h-8 px-2.5 rounded-full capitalize font-medium transition cursor-pointer ${
                    traceStatus === st ? "bg-[var(--env-card-bg)] shadow-sm" : "text-[var(--env-muted)] "
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void refreshTraces()}
              className="h-9 px-3 rounded-full border border-[var(--env-card-border)] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingTrace ? "animate-spin" : ""}`} />{tr("refresh")}</button>
            <span className="text-[12px] text-[var(--env-muted)] px-1">{tr("lastRetentiondaysDays", { retentionDays: retentionDays })}</span>
          </div>

          {traces.length === 0 ? (
            <div className="p-10 text-center text-[13px] text-[var(--env-muted)]">
              {loadingTrace ? tr("searchingMessageLogs") : tr("noMatchingMessageEventsFound")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="text-[12px] tracking-[0.06em] text-[var(--env-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tr("direction")}</th>
                    <th className="px-3 py-3 font-semibold">{tr("fromTo")}</th>
                    <th className="px-3 py-3 font-semibold">{tr("subject")}</th>
                    <th className="px-3 py-3 font-semibold">{tr("status")}</th>
                    <th className="px-4 py-3 font-semibold text-right">{tr("time")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--env-border-subtle)]">
                  {traces.map((t) => (
                    <tr key={t.id} className="hover:bg-[var(--env-row-hover)]">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          {t.direction === "outbound" ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--env-accent-ink)]" />
                          ) : (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-[var(--env-success)]" />
                          )}
                          {t.direction === "outbound" ? tr("outbound") : tr("inbound")}
                        </span>
                      </td>
                      <td className="px-3 py-3 max-w-[240px]">
                        <div className="truncate font-medium">{t.fromEmail}</div>
                        <div className="truncate text-[var(--env-muted)]">
                          → {t.recipient}
                        </div>
                      </td>
                      <td className="px-3 py-3 max-w-[260px]">
                        <div className="truncate">{t.subject || tr("noSubject")}</div>
                        {t.error && (
                          <div className="truncate text-[12px] text-[var(--env-danger)]" title={t.error}>
                            {t.smtpCode ? `${t.smtpCode}: ` : ""}{t.error}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[12px] font-medium capitalize ${
                            t.status === "sent" || t.status === "received"
                              ? "bg-[var(--env-success)]/12 text-[var(--env-success)]"
                              : t.status === "failed" || t.status === "spam"
                              ? "bg-[var(--env-danger)]/12 text-[var(--env-danger)]"
                              : "bg-[var(--env-warning)]/12 text-[var(--env-warning)]"
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-[var(--env-muted)]">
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
          <div className="p-3 flex flex-wrap items-center gap-2 border-b border-[var(--env-border-subtle)]">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--env-muted)]" />
              <input
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder={tr("searchByAdminActionOr")}
                className={`${inputCls} pl-9`}
              />
            </div>
            <button
              type="button"
              onClick={() => void refreshAudit()}
              className="h-9 px-3 rounded-full border border-[var(--env-card-border)] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? "animate-spin" : ""}`} />{tr("refresh")}</button>
          </div>

          {logs.length === 0 ? (
            <div className="p-10 text-center text-[13px] text-[var(--env-muted)]">
              {loadingAudit ? tr("loadingAuditEvents") : tr("noAdminAuditEventsRecorded")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="text-[12px] tracking-[0.06em] text-[var(--env-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tr("action")}</th>
                    <th className="px-3 py-3 font-semibold">{tr("target")}</th>
                    <th className="px-3 py-3 font-semibold">{tr("admin")}</th>
                    <th className="px-3 py-3 font-semibold">IP</th>
                    <th className="px-4 py-3 font-semibold text-right">{tr("time")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--env-border-subtle)]">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-[var(--env-row-hover)]">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-lg bg-[var(--sl-muted)] font-mono text-[12px]">
                          {l.action}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-medium max-w-[240px] truncate">{l.target || "—"}</td>
                      <td className="px-3 py-3 text-[var(--env-muted)]">{l.actorEmail || tr("system2")}</td>
                      <td className="px-3 py-3 text-[var(--env-muted)] font-mono text-[12px]">{l.ip || "—"}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-[var(--env-muted)]">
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
