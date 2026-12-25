"use client";

import { showNumericDay } from "@/lib/date-display";
import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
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
  const t = useTranslations("domains");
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
        setIpError(data.error || t("failedCheckIp"));
        return;
      }
      setIpRep(data);
      if (data.ip) setIpInput(data.ip);
    } catch {
      setIpError(t("networkErrIp"));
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
        setUploadMsg(data.error || t("failedImportDmarc"));
      } else if (data.duplicate) {
        setUploadMsg(t("reportAlreadyHere"));
      } else {
        setUploadMsg(t("reportAddedFor", { domain: data.parsed?.domain || t("yourDomain") }));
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
        setUploadMsg(t("scanResult", { scanned: data.scanned, imported: data.imported, duplicates: data.duplicates }));
        await loadReports("");
      } else {
        setUploadMsg(data.error || t("scanFailed"));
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
      title={t("dmarcTitle")}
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
            {t("scanInbox")}
          </button>
          <label className={buttonClass("primary", "md")}>
            <Upload />
            {t("uploadReport")}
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
          title={t("whoSendsTitle")}
          description={t("whoSendsDesc")}
        />

        {uploadMsg && <Notice>{uploadMsg}</Notice>}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-[var(--env-muted)]">
          <span>
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{summary.totalReports}</span>{" "}
            {t("statReports", { count: summary.totalReports })}
          </span>
          <span>
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{summary.totalMessages}</span>{" "}
            {t("statMessages", { count: summary.totalMessages })}
          </span>
          <span>
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{passRate}%</span> {t("statPassed")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="font-semibold text-[var(--env-text)] tabular-nums">{summary.failMessages}</span> {t("statFailed")}
            {summary.failMessages > 0 && <StatusPill tone="warn">{t("checkBelow")}</StatusPill>}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <section className="lg:col-span-2 min-w-0">
            <h3 className="text-[15px] font-semibold mb-2">{t("reportsHeading")}</h3>
            <div className="max-h-[460px] overflow-y-auto -mx-2">
              {reports.length === 0 ? (
                <p className="px-2 py-6 text-[13px] text-[var(--env-muted)]">
                  {t("noReportsYet")}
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
                          {r.reporter_org || t("unknownSender")}
                        </span>
                        <span className="shrink-0 text-[12px] text-[var(--env-muted)] tabular-nums">
                          {showNumericDay(new Date(r.date_end))}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[12.5px] text-[var(--env-muted)]">
                        <span className="truncate">
                          {t("domainPolicy", { domain: r.domain, policy: r.policy_p })}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {t("passedCount", { count: r.pass_count })}
                          {r.fail_count > 0 && (
                            <span className="text-amber-700 dark:text-amber-300"> · {t("failedCount", { count: r.fail_count })}</span>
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
            <h3 className="text-[15px] font-semibold mb-2">{t("sendingServersHeading")}</h3>
            <div className="overflow-x-auto rounded-xl ring-1 ring-inset ring-[var(--env-card-border)]">
              <table className="w-full text-[13px]">
                <thead className="text-[var(--env-muted)] text-left">
                  <tr className="border-b border-[var(--env-card-border)]">
                    <th className="px-3 py-2 font-medium">{t("colServerIp")}</th>
                    <th className="px-3 py-2 font-medium">{t("colEmails")}</th>
                    <th className="px-3 py-2 font-medium">DKIM</th>
                    <th className="px-3 py-2 font-medium">SPF</th>
                    <th className="px-3 py-2 font-medium">{t("colActionTaken")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
                  {records.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-[var(--env-muted)]">
                        {t("pickReportPrompt")}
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
                            title={t("checkIpTitle")}
                            className="font-mono text-[12.5px] hover:underline underline-offset-2 cursor-pointer"
                          >
                            {rec.source_ip}
                          </button>
                        </td>
                        <td className="px-3 py-2 tabular-nums">{rec.count}</td>
                        <td className="px-3 py-2">{pill(rec.dkim_result === "pass", rec.dkim_result)}</td>
                        <td className="px-3 py-2">{pill(rec.spf_result === "pass", rec.spf_result)}</td>
                        <td className="px-3 py-2 text-[var(--env-muted)]">
                          {rec.disposition === "none" ? t("delivered") : rec.disposition}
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
          title={t("blocklistCardTitle")}
          description={t("blocklistCardDesc")}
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
              placeholder={t("ipPlaceholder")}
              aria-label={t("ipAria")}
              className={`${fieldClass} font-mono w-64 max-w-full`}
            />
            <button
              type="submit"
              disabled={ipLoading || !ipInput.trim()}
              className={buttonClass("secondary", "md")}
            >
              <RefreshCw className={ipLoading ? "animate-spin" : ""} />
              {t("check")}
            </button>
          </form>

          {topIps.length > 0 && (
            <div className="py-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] text-[var(--env-muted)] mr-1">{t("fromYourReports")}</span>
              {topIps.map((item) => (
                <button
                  key={item.source_ip}
                  type="button"
                  onClick={() => {
                    setIpInput(item.source_ip);
                    void checkIp(item.source_ip);
                  }}
                  className={buttonClass("ghost", "sm", "font-mono")}
                  title={t("passedRatioTitle", { passed: item.pass_count, total: item.total_count })}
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
                    <CheckCircle2 className="size-3.5" /> {t("notOnBlocklist")}
                  </StatusPill>
                ) : ipRep.status === "listed" ? (
                  <StatusPill tone="err">
                    <ShieldAlert className="size-3.5" /> {t("onBlocklists", { count: ipRep.listedOn.length })}
                  </StatusPill>
                ) : (
                  <StatusPill>{t("privateAddress")}</StatusPill>
                )}
              </div>
              <div className="text-[13px] text-[var(--env-muted)] flex items-center gap-1.5">
                <Globe className="size-3.5" />
                {ipRep.ptr || t("noPtrSet")}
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
