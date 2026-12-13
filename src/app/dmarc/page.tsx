"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import {
  ShieldCheck,
  ShieldAlert,
  Upload,
  Inbox,
  ArrowLeft,
  Globe,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Server,
} from "lucide-react";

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
      const res = await fetch("/api/dmarc/reports", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setUploadMsg(data.error || "Failed to import DMARC report");
      } else if (data.duplicate) {
        setUploadMsg("Report already imported.");
      } else {
        setUploadMsg(
          `Imported report ${data.parsed?.reportId || ""} (${data.parsed?.domain || ""}).`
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
      const res = await fetch("/api/dmarc/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan_inbox" }),
      });
      const data = await res.json();
      if (res.ok) {
        setUploadMsg(
          `Scanned ${data.scanned} attachment(s): imported ${data.imported} new report(s), ${data.duplicates} already present.`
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

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      <header className="border-b border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Mail
            </Link>
            <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" />
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-copper-700 dark:text-copper-400" />
              <h1 className="text-sm sm:text-base font-semibold">
                DMARC Reports (rua) & Sending IP Reputation
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => void handleScanInbox()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-[var(--env-card-bg)] dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-medium disabled:opacity-50"
            >
              <Inbox className="w-3.5 h-3.5" />
              Scan Inbox
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-copper-500 hover:bg-copper-600 text-[var(--env-text)] text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload RUA (.xml / .gz / .zip)
              <input
                type="file"
                accept=".xml,.gz,.zip"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {uploadMsg && (
          <div className="rounded-2xl border border-copper-200 dark:border-copper-800 bg-copper-50/70 dark:bg-copper-950/30 px-4 py-2.5 text-xs text-copper-800 dark:text-copper-200">
            {uploadMsg}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[var(--env-card-bg)] dark:bg-zinc-900 p-4">
            <div className="text-xs text-zinc-500">DMARC Reports</div>
            <div className="text-2xl font-bold mt-1">{summary.totalReports}</div>
          </div>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[var(--env-card-bg)] dark:bg-zinc-900 p-4">
            <div className="text-xs text-zinc-500">Messages Covered</div>
            <div className="text-2xl font-bold mt-1">{summary.totalMessages}</div>
          </div>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[var(--env-card-bg)] dark:bg-zinc-900 p-4">
            <div className="text-xs text-zinc-500">DMARC Pass Rate</div>
            <div className="text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">
              {passRate}%
            </div>
          </div>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[var(--env-card-bg)] dark:bg-zinc-900 p-4">
            <div className="text-xs text-zinc-500">Failed Alignment</div>
            <div className="text-2xl font-bold mt-1 text-amber-600 dark:text-amber-400">
              {summary.failMessages}
            </div>
          </div>
        </div>

        {/* Sending IP Reputation Monitor */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[var(--env-card-bg)] dark:bg-zinc-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Server className="w-4 h-4 text-copper-700 dark:text-copper-400" />
                IP blocklist check
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Your mail is sent through Mailgun, which looks after its own sending addresses. Use this to check
                any IP from your DMARC reports (click one below) against Spamhaus, SpamCop, Barracuda and SORBS.
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void checkIp(ipInput);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={ipInput}
                onChange={(e) => setIpInput(e.target.value)}
                placeholder="e.g. 203.0.113.10"
                className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs font-mono w-44"
              />
              <button
                type="submit"
                disabled={ipLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${ipLoading ? "animate-spin" : ""}`}
                />
                Check IP
              </button>
            </form>
          </div>

          {ipError && (
            <p className="text-xs text-red-600 dark:text-red-400">{ipError}</p>
          )}

          {ipRep && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 p-3.5">
                <div className="text-[11px] text-zinc-500">Target IP & PTR</div>
                <div className="text-sm font-mono font-semibold mt-1">
                  {ipRep.ip}
                </div>
                <div className="text-xs text-zinc-500 mt-1 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  {ipRep.ptr || "No PTR record found"}
                </div>
              </div>

              <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 p-3.5">
                <div className="text-[11px] text-zinc-500">Overall Status</div>
                <div className="mt-1.5 flex items-center gap-2">
                  {ipRep.status === "clean" ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                        Clean (Not Listed)
                      </span>
                    </>
                  ) : ipRep.status === "listed" ? (
                    <>
                      <ShieldAlert className="w-5 h-5 text-red-500" />
                      <span className="text-sm font-semibold text-red-600 dark:text-red-400">
                        Listed on {ipRep.listedOn.length} DNSBL(s)
                      </span>
                    </>
                  ) : (
                    <span className="text-sm font-semibold text-zinc-500">
                      Private / Local IP
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 p-3.5">
                <div className="text-[11px] text-zinc-500 mb-1.5">
                  DNSBL Checks
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ipRep.listedOn.map((b) => (
                    <span
                      key={b.zone}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[11px] font-medium"
                    >
                      <XCircle className="w-3 h-3" />
                      {b.name}
                    </span>
                  ))}
                  {ipRep.cleanOn.map((b) => (
                    <span
                      key={b.zone}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {b.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {topIps.length > 0 && (
            <div className="pt-2">
              <div className="text-[12px] font-medium text-zinc-500 mb-2">
                Sending IPs seen in DMARC reports (click to check reputation)
              </div>
              <div className="flex flex-wrap gap-2">
                {topIps.map((item) => (
                  <button
                    key={item.source_ip}
                    type="button"
                    onClick={() => {
                      setIpInput(item.source_ip);
                      void checkIp(item.source_ip);
                    }}
                    className="px-2.5 py-1 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-mono hover:bg-copper-50 dark:hover:bg-copper-950/40"
                  >
                    {item.source_ip}{" "}
                    <span className="text-zinc-400">
                      ({item.pass_count}/{item.total_count} pass)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Reports + Records */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <section className="lg:col-span-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[var(--env-card-bg)] dark:bg-zinc-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 text-[12px] font-medium text-zinc-500">
              Aggregate Reports
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[460px] overflow-y-auto">
              {reports.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  No DMARC reports yet. Upload a .xml/.gz/.zip RUA file or click &ldquo;Scan Inbox&rdquo;.
                </div>
              ) : (
                reports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedReportId(r.id);
                      void loadReports(r.id);
                    }}
                    className={`w-full text-left px-4 py-3 transition ${
                      selectedReportId === r.id
                        ? "bg-copper-50/70 dark:bg-copper-950/40"
                        : "hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">
                        {r.reporter_org || "Unknown Reporter"}
                      </span>
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">
                        p={r.policy_p}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 font-mono mt-0.5">
                      {r.domain}
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-[11px] text-zinc-500">
                      <span>{new Date(r.date_end).toLocaleDateString()}</span>
                      <span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          {r.pass_count} pass
                        </span>{" "}
                        /{" "}
                        <span className="text-amber-600 dark:text-amber-400 font-medium">
                          {r.fail_count} fail
                        </span>
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className="lg:col-span-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[var(--env-card-bg)] dark:bg-zinc-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 text-[12px] font-medium text-zinc-500">
              Source IP Breakdown
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Source IP</th>
                    <th className="text-left px-4 py-2.5 font-medium">Count</th>
                    <th className="text-left px-4 py-2.5 font-medium">DKIM</th>
                    <th className="text-left px-4 py-2.5 font-medium">SPF</th>
                    <th className="text-left px-4 py-2.5 font-medium">Disposition</th>
                    <th className="text-left px-4 py-2.5 font-medium">Header From</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {records.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-zinc-500">
                        Select a report to view per-IP authentication records.
                      </td>
                    </tr>
                  ) : (
                    records.map((rec) => (
                      <tr key={rec.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30">
                        <td className="px-4 py-2.5 font-mono">
                          <button
                            type="button"
                            onClick={() => {
                              setIpInput(rec.source_ip);
                              void checkIp(rec.source_ip);
                            }}
                            className="text-copper-700 dark:text-copper-400 hover:underline"
                          >
                            {rec.source_ip}
                          </button>
                        </td>
                        <td className="px-4 py-2.5 font-semibold">{rec.count}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                              rec.dkim_result === "pass"
                                ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                            }`}
                          >
                            {rec.dkim_result}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                              rec.spf_result === "pass"
                                ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                            }`}
                          >
                            {rec.spf_result}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono">{rec.disposition}</td>
                        <td className="px-4 py-2.5 font-mono text-zinc-500">
                          {rec.header_from}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
