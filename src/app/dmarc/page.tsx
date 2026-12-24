"use client";

import { showNumericDay } from "@/lib/date-display";
import React, { useEffect, useState } from "react";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { ShieldAlert, Upload, Inbox, Globe, RefreshCw, CheckCircle2, XCircle } from "lucide-react";
import { AppPageShell } from "@/components/AppPageShell";
import {
  buttonClass,
  fieldClass,
  Notice,
  SectionHeader,
  SettingCard,
  StatusPill,
} from "@/components/settings/SettingsUi";
import { sendRequest } from "@/lib/client-request";

interface DmarcReportRow {
  id: string;
  domain: string;
  report_id: string;
  reporter_org: string;
  reporter_email: string;
  date_begin: string;
  date_end: string;
  policy_p: string;
  total_count: number;
  pass_count: number;
  fail_count: number;
}

interface DmarcRecordRow {
  id: string;
  source_ip: string;
  count: number;
  disposition: string;
  dkim_result: string;
  spf_result: string;
  header_from: string;
  dkim_domain: string;
  spf_domain: string;
}

interface IpRep {
  ip: string;
  ptr: string | null;
  status: "clean" | "listed" | "private";
  listedOn: Array<{ zone: string; name: string }>;
  cleanOn: Array<{ zone: string; name: string }>;
  checkedAt: string;
}

export default function DmarcPage() {
  // Show this page in the same colour theme and light/dark mode as the rest of the app.
  useEffect(() => {
    applyZinqTheme(resolveActiveTheme(), { persist: false });
  }, []);
  const [reports, setReports] = useState<DmarcReportRow[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>("");
  const [records, setRecords] = useState<DmarcRecordRow[]>([]);
  const [topIps, setTopIps] = useState<
    Array<{ source_ip: string; total_count: number; pass_count: number }>
  >([]);
  const [summary, setSummary] = useState({
    totalReports: 0,
    totalMessages: 0,
    passMessages: 0,
    failMessages: 0,
  });

  const [ipInput, setIpInput] = useState("");
  const [ipRep, setIpRep] = useState<IpRep | null>(null);
  const [ipLoading, setIpLoading] = useState(false);
  const [ipError, setIpError] = useState("");

  const [uploadMsg, setUploadMsg] = useState("");
  const [uploading, setUploading] = useState(false);

  async function loadReports(reportId = selectedReportId) {
    const res = await fetch(
      `/api/dmarc/reports${reportId ? `?reportId=${encodeURIComponent(reportId)}` : ""}`
    );
    if (!res.ok) return;
    const data = await res.json();
    setReports(data.reports || []);
    setRecords(data.records || []);
    setTopIps(data.topIps || []);
    if (data.summary) setSummary(data.summary);
    if (!reportId && data.reports?.[0]?.id) {
      setSelectedReportId(data.reports[0].id);
      void loadReports(data.reports[0].id);
    }
  }

  async function checkIp(targetIp?: string) {
    setIpLoading(true);
    setIpError("");
    try {
      const q = targetIp ?? ipInput.trim();
      const res = await fetch(
        `/api/dmarc/reputation${q ? `?ip=${encodeURIComponent(q)}` : ""}`
      );
      const data = await res.json();
      if (!res.ok) {
        setIpError(data.error || "Failed to check IP");
        return;
      }
      setIpRep(data);
      if (data.ip) setIpInput(data.ip);
    } catch {
      setIpError("Network error checking IP reputation");
    } finally {
      setIpLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadReports("");
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadMsg("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await sendRequest("/api/dmarc/reports", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setUploadMsg(data.error || "Failed to import DMARC report");
      } else if (data.duplicate) {
        setUploadMsg("This report is already here.");
      } else {
        setUploadMsg(
          `Report added for ${data.parsed?.domain || "your domain"}.`
        );
        setSelectedReportId(data.id);
        await loadReports(data.id);
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleScanInbox() {
    setUploading(true);
    setUploadMsg("");
    try {
      const res = await sendRequest("/api/dmarc/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan_inbox" }),
      });
      const data = await res.json();
      if (res.ok) {
        setUploadMsg(
          `Checked ${data.scanned} ${data.scanned === 1 ? "attachment" : "attachments"}: ${data.imported} new ${data.imported === 1 ? "report" : "reports"}, ${data.duplicates} already here.`
        );
        await loadReports("");
      } else {
        setUploadMsg(data.error || "Scan failed");
      }
    } finally {
      setUploading(false);
    }
  }

  const passRate =
    summary.totalMessages > 0
      ? Math.round((summary.passMessages / summary.totalMessages) * 100)
      : 100;

  const pill = (ok: boolean, text: string) => (
    <StatusPill tone={ok ? "ok" : "err"}>{text}</StatusPill>
  );

  return (
    <AppPageShell
      title="DMARC reports"
      applyTheme={false}
      actions={
        <>
          <button
            type="button"
            disabled={uploading}
            onClick={() => void handleScanInbox()}
            className={buttonClass("secondary", "md", "hidden sm:inline-flex")}
          >
            <Inbox />
            Scan inbox
          </button>
          <label className={buttonClass("primary", "md")}>
            <Upload />
            Upload report
            <input
              type="file"
              accept=".xml,.gz,.zip"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </>
      }
    >
      <div className="space-y-8">
        <SectionHeader
          title="Who sends mail as your domain"
          description="Mail providers like Google send daily reports of every server that used your domain, and whether it passed the checks. Upload a report (.xml, .gz or .zip) or let Zinq find them in your inbox."
        />

        {uploadMsg && <Notice>{uploadMsg}</Notice>}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-[var(--env-muted)]">
          <span>
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{summary.totalReports}</span>{" "}
            {summary.totalReports === 1 ? "report" : "reports"}
          </span>
          <span>
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{summary.totalMessages}</span>{" "}
            {summary.totalMessages === 1 ? "message" : "messages"} covered
          </span>
          <span>
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{passRate}%</span> passed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{summary.failMessages}</span> failed
            {summary.failMessages > 0 && <StatusPill tone="warn">Check below</StatusPill>}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <section className="lg:col-span-2 min-w-0">
            <h3 className="text-[15px] font-semibold mb-2">Reports</h3>
            <div className="max-h-[460px] overflow-y-auto -mx-2">
              {reports.length === 0 ? (
                <p className="px-2 py-6 text-[13px] text-[var(--env-muted)]">
                  No reports yet. Upload one, or click Scan inbox.
                </p>
              ) : (
                reports.map((r) => {
                  const active = selectedReportId === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setSelectedReportId(r.id);
                        void loadReports(r.id);
                      }}
                      style={active ? { backgroundColor: "var(--env-row-selected)" } : undefined}
                      className={`w-full text-left rounded-xl px-3 py-2.5 transition-colors cursor-pointer ${
                        active ? "" : "hover:bg-[var(--env-row-hover)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">
                          {r.reporter_org || "Unknown sender"}
                        </span>
                        <span className="shrink-0 text-[12px] text-[var(--env-muted)] tabular-nums">
                          {showNumericDay(new Date(r.date_end))}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[12.5px] text-[var(--env-muted)]">
                        <span className="truncate">
                          {r.domain} · policy {r.policy_p}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {r.pass_count} passed
                          {r.fail_count > 0 && (
                            <span className="text-amber-700 dark:text-amber-300"> · {r.fail_count} failed</span>
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className="lg:col-span-3 min-w-0">
            <h3 className="text-[15px] font-semibold mb-2">Sending servers in this report</h3>
            <div className="overflow-x-auto rounded-xl ring-1 ring-inset ring-[var(--env-card-border)]">
              <table className="w-full text-[13px]">
                <thead className="text-[var(--env-muted)] text-left">
                  <tr className="border-b border-[var(--env-card-border)]">
                    <th className="px-3 py-2 font-medium">Server IP</th>
                    <th className="px-3 py-2 font-medium">Emails</th>
                    <th className="px-3 py-2 font-medium">DKIM</th>
                    <th className="px-3 py-2 font-medium">SPF</th>
                    <th className="px-3 py-2 font-medium">Action taken</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
                  {records.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-[var(--env-muted)]">
                        Pick a report to see the servers in it.
                      </td>
                    </tr>
                  ) : (
                    records.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[var(--env-row-hover)]">
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIpInput(rec.source_ip);
                              void checkIp(rec.source_ip);
                            }}
                            title="Check this IP on blocklists"
                            className="font-mono text-[12.5px] hover:underline underline-offset-2 cursor-pointer"
                          >
                            {rec.source_ip}
                          </button>
                        </td>
                        <td className="px-3 py-2 tabular-nums">{rec.count}</td>
                        <td className="px-3 py-2">{pill(rec.dkim_result === "pass", rec.dkim_result)}</td>
                        <td className="px-3 py-2">{pill(rec.spf_result === "pass", rec.spf_result)}</td>
                        <td className="px-3 py-2 text-[var(--env-muted)]">
                          {rec.disposition === "none" ? "Delivered" : rec.disposition}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <SettingCard
          title="Check a server on blocklists"
          description="Your mail is sent through Mailgun, which looks after its own servers. Use this for any server in your reports: it checks Spamhaus, SpamCop, Barracuda and SORBS."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (ipInput.trim()) void checkIp(ipInput);
            }}
            className="flex flex-wrap items-center gap-2 py-1"
          >
            <input
              type="text"
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              placeholder="IP address, for example 203.0.113.10"
              aria-label="IP address"
              className={`${fieldClass} font-mono w-64 max-w-full`}
            />
            <button
              type="submit"
              disabled={ipLoading || !ipInput.trim()}
              className={buttonClass("secondary", "md")}
            >
              <RefreshCw className={ipLoading ? "animate-spin" : ""} />
              Check
            </button>
          </form>

          {topIps.length > 0 && (
            <div className="py-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] text-[var(--env-muted)] mr-1">From your reports:</span>
              {topIps.map((item) => (
                <button
                  key={item.source_ip}
                  type="button"
                  onClick={() => {
                    setIpInput(item.source_ip);
                    void checkIp(item.source_ip);
                  }}
                  className={buttonClass("ghost", "sm", "font-mono")}
                  title={`${item.pass_count} of ${item.total_count} passed`}
                >
                  {item.source_ip}
                </button>
              ))}
            </div>
          )}

          {ipError && (
            <div className="py-3">
              <Notice tone="err">{ipError}</Notice>
            </div>
          )}

          {ipRep && (
            <div className="py-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-medium">{ipRep.ip}</span>
                {ipRep.status === "clean" ? (
                  <StatusPill tone="ok">
                    <CheckCircle2 className="size-3.5" /> Not on any blocklist
                  </StatusPill>
                ) : ipRep.status === "listed" ? (
                  <StatusPill tone="err">
                    <ShieldAlert className="size-3.5" /> On {ipRep.listedOn.length}{" "}
                    {ipRep.listedOn.length === 1 ? "blocklist" : "blocklists"}
                  </StatusPill>
                ) : (
                  <StatusPill>Private address</StatusPill>
                )}
              </div>
              <div className="text-[13px] text-[var(--env-muted)] flex items-center gap-1.5">
                <Globe className="size-3.5" />
                {ipRep.ptr || "No reverse name (PTR) set"}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ipRep.listedOn.map((b) => (
                  <StatusPill key={b.zone} tone="err">
                    <XCircle className="size-3" /> {b.name}
                  </StatusPill>
                ))}
                {ipRep.cleanOn.map((b) => (
                  <StatusPill key={b.zone} tone="ok">
                    <CheckCircle2 className="size-3" /> {b.name}
                  </StatusPill>
                ))}
              </div>
            </div>
          )}
        </SettingCard>
      </div>
    </AppPageShell>
  );
}
