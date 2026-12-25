"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Copy, Check, Download, Globe } from "lucide-react";

const BRAND_NAME = "zinq mail";

interface DnsRecord {
  type: string;
  host: string;
  value: string;
  priority: number | null;
  purpose?: string;
}

interface HelperPayload {
  domain: string;
  note?: string;
  records: DnsRecord[];
}

function DnsHelperInner() {
  const t = useTranslations("domains");
  const params = useSearchParams();
  const [copiedKey, setCopiedKey] = useState("");

  const payload = useMemo<HelperPayload | null>(() => {
    const raw = params.get("data");
    if (!raw) return null;
    try {
      const json = decodeURIComponent(escape(atob(raw)));
      return JSON.parse(json) as HelperPayload;
    } catch {
      return null;
    }
  }, [params]);

  function copyVal(key: string, val: string) {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 1800);
  }

  function downloadZone() {
    if (!payload) return;
    const lines = [
      `; Zinq Mail DNS records for ${payload.domain}`,
      `$ORIGIN ${payload.domain}.`,
      `$TTL 300`,
      "",
      ...payload.records.map((r) => {
        const prio = r.type === "MX" && r.priority != null ? `${r.priority} ` : "";
        // Host names in a zone file must end with "." or they get $ORIGIN appended.
        const fq = (v: string) => (v.endsWith(".") ? v : `${v}.`);
        const val =
          r.type === "TXT"
            ? `"${r.value}"`
            : r.type === "MX" || r.type === "CNAME"
              ? fq(r.value)
              : r.type === "SRV"
                ? r.value.replace(/(\S+)$/, (t) => fq(t))
                : r.value;
        return `${r.host}\t300\tIN\t${r.type}\t${prio}${val}`;
      }),
    ];
    const blob = new Blob([lines.join("\n") + "\n"], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${payload.domain}.zone`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!payload) {
    return (
      <div className="min-h-screen bg-[var(--env-canvas-bg)] text-[var(--env-text)] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[var(--env-card-bg)] sl-shadow-soft p-6 text-center space-y-2">
          <Globe className="h-7 w-7 mx-auto text-[var(--env-muted)]" />
          <h1 className="font-[family-name:var(--font-display)] text-lg font-semibold">
            {t("helperIncomplete")}
          </h1>
          <p className="text-xs text-[var(--env-muted)]">
            {t("helperIncompleteHint")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--env-canvas-bg)] text-[var(--env-text)] py-10 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <img src="/zinq-logo.svg" alt={BRAND_NAME} className="h-7 w-auto" />
          <span className="px-2.5 py-1 rounded-md border border-[var(--env-card-border)] bg-[var(--env-card-bg)] font-mono text-[12px] text-[var(--env-muted)]">
            {t("dnsHelper")}
          </span>
        </div>

        <div className="rounded-3xl bg-[var(--env-card-bg)] sl-shadow-soft p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-[-0.02em]">
                {t("addDnsForDomain", { domain: payload.domain })}
              </h1>
              <p className="text-sm text-[var(--env-muted)] mt-1">
                {t("addDnsCountHint", { count: payload.records.length })}
              </p>
            </div>
            <button
              type="button"
              onClick={downloadZone}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] text-xs font-semibold hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {t("downloadZone")}
            </button>
          </div>

          {payload.note && (
            <div className="p-3 rounded-xl bg-[var(--env-canvas-bg)] border border-[var(--env-card-border)] text-xs text-[var(--env-text)]">
              <span className="font-semibold">{t("noteFromOwner")}</span>
              {payload.note}
            </div>
          )}

          <div className="rounded-xl border border-[var(--env-card-border)] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--env-canvas-bg)] border-b border-[var(--env-card-border)] text-[var(--env-muted)]">
                <tr>
                  <th className="px-3.5 py-2.5">{t("colType")}</th>
                  <th className="px-3.5 py-2.5">{t("colHost")}</th>
                  <th className="px-3.5 py-2.5">{t("colValue")}</th>
                  <th className="px-3.5 py-2.5 text-right">{t("colCopy")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--env-card-border)]">
                {payload.records.map((rec, i) => {
                  const key = `rec-${i}`;
                  return (
                    <tr key={key}>
                      <td className="px-3.5 py-2.5 font-mono font-semibold">
                        {rec.type}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[var(--env-muted)]">
                        {rec.host}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[12px] break-all">
                        {rec.priority != null ? `${rec.priority} ` : ""}
                        {rec.value}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => copyVal(key, rec.value)}
                          className="p-1.5 rounded-md hover:bg-[var(--env-row-hover)] cursor-pointer"
                          title={t("copyValue")}
                        >
                          {copiedKey === key ? (
                            <Check className="h-3.5 w-3.5 text-[var(--env-success)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-[var(--env-muted)]" />
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DnsHelperPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--env-canvas-bg)]" />}>
      <DnsHelperInner />
    </Suspense>
  );
}
