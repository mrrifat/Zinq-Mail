"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Zap,
  Send,
  Terminal,
  Copy,
  Check,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";

interface DnsSetupCardProps {
  domain: DomainSummary;
  onVerified?: () => void;
  verifyResult?: {
    verified: boolean;
    checks?: Record<
      "mx" | "spf" | "dkim" | "dmarc",
      { ok: boolean; records: string[]; error?: string }
    >;
  };
  verifying?: boolean;
  onVerify?: () => void;
}

type SetupPath = "auto" | "webmaster" | "manual";

type ConnectPlan =
  | { mode: "domain-connect"; provider: string; applyUrl: string }
  | { mode: "cloudflare-token"; provider: string; dnsUrl: string | null }
  | { mode: "manual"; provider: string | null; dnsUrl: string | null; reason: string };

export function DnsSetupCard({
  domain,
  verifyResult,
  verifying,
  onVerify,
  onVerified,
}: DnsSetupCardProps) {
  const [path, setPath] = useState<SetupPath>("auto");
  const [copiedKey, setCopiedKey] = useState("");
  const [cfZoneId, setCfZoneId] = useState("");
  const [cfToken, setCfToken] = useState("");
  const [cfRunning, setCfRunning] = useState(false);
  const [cfStatus, setCfStatus] = useState("");

  const [webEmail, setWebEmail] = useState("");
  const [webNote, setWebNote] = useState("");
  const [helperCopied, setHelperCopied] = useState(false);

  const [plan, setPlan] = useState<ConnectPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState("");
  const [showCfForm, setShowCfForm] = useState(false);
  const [waitingForProvider, setWaitingForProvider] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const records = domain.dnsRecords || [];

  // After the provider's window opens, re-check DNS when the customer comes
  // back to this tab and every 20 seconds for 3 minutes.
  useEffect(() => {
    if (!waitingForProvider || domain.verified) return;
    const onFocus = () => onVerify?.();
    window.addEventListener("focus", onFocus);
    let ticks = 0;
    pollRef.current = setInterval(() => {
      ticks += 1;
      onVerify?.();
      if (ticks >= 9) setWaitingForProvider(false);
    }, 20_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [waitingForProvider, domain.verified, onVerify]);

  async function connectAutomatically() {
    setPlanLoading(true);
    setPlanError("");
    try {
      const res = await fetch(`/api/domains/${domain.id}/domain-connect`);
      const data = await res.json();
      if (!res.ok) {
        setPlanError(data.error || "Could not check your DNS provider.");
        return;
      }
      setPlan(data as ConnectPlan);
      if (data.mode === "domain-connect") {
        window.open(data.applyUrl, "_blank", "noopener");
        setWaitingForProvider(true);
      } else if (data.mode === "cloudflare-token") {
        setShowCfForm(true);
      }
    } catch {
      setPlanError("Could not check your DNS provider. Please try again.");
    } finally {
      setPlanLoading(false);
    }
  }

  function copyValue(key: string, val: string) {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 1800);
  }

  function buildZoneFile(): string {
    const lines = [
      `; Zinq Mail DNS Zone Records for ${domain.name}`,
      `$ORIGIN ${domain.name}.`,
      `$TTL 300`,
      "",
    ];
    for (const r of records) {
      const host = r.host === "@" ? "@" : r.host;
      const prio = r.type === "MX" && r.priority != null ? `${r.priority} ` : "";
      const val = r.type === "TXT" ? `"${r.value}"` : r.value;
      lines.push(`${host}\t300\tIN\t${r.type}\t${prio}${val}`);
    }
    return lines.join("\n") + "\n";
  }

  function downloadZoneFile() {
    const blob = new Blob([buildZoneFile()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${domain.name}.zone`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function buildHelperUrl(): string {
    if (typeof window === "undefined") return "";
    const payload = btoa(
      unescape(
        encodeURIComponent(
          JSON.stringify({
            domain: domain.name,
            note: webNote.trim(),
            records,
          })
        )
      )
    );
    return `${window.location.origin}/dns-helper?data=${encodeURIComponent(payload)}`;
  }

  async function pushToCloudflare(e: React.FormEvent) {
    e.preventDefault();
    setCfRunning(true);
    setCfStatus("");
    try {
      const res = await fetch(`/api/domains/${domain.id}/cloudflare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zoneId: cfZoneId, apiToken: cfToken }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setCfStatus("All DNS records pushed to Cloudflare. Running live verification...");
        onVerify?.();
        onVerified?.();
      } else {
        const firstErr = data.results?.find((r: { ok: boolean; detail?: string }) => !r.ok)?.detail;
        setCfStatus(data.error || firstErr || "Some records could not be added.");
      }
    } finally {
      setCfRunning(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header + Verify button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-[family-name:var(--font-display)] text-base font-semibold text-slate-900 dark:text-white">
              {domain.name}
            </h3>
            {domain.verified ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Verified
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300">
                <AlertCircle className="h-3 w-3" />
                DNS pending
              </span>
            )}
          </div>
        </div>

        {onVerify && (
          <button
            type="button"
            onClick={onVerify}
            disabled={verifying}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-zinc-800 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`} />
            {verifying ? "Checking DNS..." : "Verify DNS"}
          </button>
        )}
      </div>

      {/* 3-path selector */}
      <div className="grid sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setPath("auto")}
          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
            path === "auto"
              ? "border-[#11151B] dark:border-[var(--env-accent)] bg-[#F7F8F4] dark:bg-zinc-800/70"
              : "border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/40"
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
              <Zap className="h-3.5 w-3.5 text-[#B4481C] dark:text-[var(--env-accent)]" />
              Set it up for me
            </span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold btn-zinq-primary">
              Recommended
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            One click: we find your DNS provider and add the records for you.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setPath("webmaster")}
          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
            path === "webmaster"
              ? "border-[#11151B] dark:border-[var(--env-accent)] bg-[#F7F8F4] dark:bg-zinc-800/70"
              : "border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/40"
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white mb-1">
            <Send className="h-3.5 w-3.5" />
            Send to my web person
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            Generate a scoped DNS helper link with no console login needed.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setPath("manual")}
          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
            path === "manual"
              ? "border-[#11151B] dark:border-[var(--env-accent)] bg-[#F7F8F4] dark:bg-zinc-800/70"
              : "border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/40"
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white mb-1">
            <Terminal className="h-3.5 w-3.5" />
            I&apos;ll do it myself
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            Copy MX, SPF, DKIM, and DMARC values or export a zone file.
          </p>
        </button>
      </div>

      {/* Path 1: Connect automatically */}
      {path === "auto" && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600 dark:text-zinc-300 max-w-md">
              We look up where {domain.name}&apos;s DNS is managed. If your provider supports
              one-click setup, it asks you to approve and adds every record itself.
            </p>
            <button
              type="button"
              onClick={connectAutomatically}
              disabled={planLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              {planLoading ? "Checking your provider..." : "Connect automatically"}
            </button>
          </div>

          {planError && (
            <div className="text-xs font-medium text-red-600 dark:text-red-400">{planError}</div>
          )}

          {plan?.mode === "domain-connect" && (
            <div className="text-xs text-slate-700 dark:text-zinc-300 space-y-1">
              <div>
                A {plan.provider} window has opened. Sign in there and approve &quot;Zinq Mail&quot;.
                {waitingForProvider ? " We are checking your DNS and will mark the domain verified as soon as the records show up." : ""}
              </div>
              <a
                href={plan.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                Window didn&apos;t open? Open {plan.provider} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          {plan?.mode === "manual" && (
            <div className="text-xs text-slate-700 dark:text-zinc-300 space-y-2">
              <div>
                {plan.provider ? `Your DNS is managed at ${plan.provider}. ` : ""}
                {plan.reason} Add the records yourself in a few minutes:
              </div>
              <div className="flex flex-wrap gap-2">
                {plan.dnsUrl && (
                  <a
                    href={plan.dnsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 font-semibold hover:bg-white dark:hover:bg-zinc-800"
                  >
                    Open {plan.provider} DNS settings <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPath("manual")}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 font-semibold hover:bg-white dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Show the records to copy
                </button>
              </div>
            </div>
          )}

          {plan?.mode === "cloudflare-token" && (
            <div className="text-xs text-slate-700 dark:text-zinc-300">
              Your DNS is at Cloudflare. Paste a Cloudflare API token below and we add the records for you.
            </div>
          )}

          {!showCfForm && plan?.mode !== "cloudflare-token" && (
            <button
              type="button"
              onClick={() => setShowCfForm(true)}
              className="text-[11px] text-slate-500 underline cursor-pointer"
            >
              Use a Cloudflare API token instead
            </button>
          )}
        </div>
      )}

      {path === "auto" && showCfForm && (
        <form
          onSubmit={pushToCloudflare}
          className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 space-y-3"
        >
          <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
            Connect with Cloudflare API Token (Zone:DNS:Edit)
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            <input
              required
              value={cfZoneId}
              onChange={(e) => setCfZoneId(e.target.value)}
              placeholder="Cloudflare Zone ID"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
            />
            <input
              required
              type="password"
              value={cfToken}
              onChange={(e) => setCfToken(e.target.value)}
              placeholder="Scoped Cloudflare API Token"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              Adds {records.length} records (MX, SPF, DKIM, DMARC) with 300s TTL.
            </span>
            <button
              type="submit"
              disabled={cfRunning}
              className="px-4 py-2 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {cfRunning ? "Adding records..." : "Add DNS Records"}
            </button>
          </div>
          {cfStatus && (
            <div className="text-xs font-medium text-slate-700 dark:text-zinc-300 pt-1">
              {cfStatus}
            </div>
          )}
        </form>
      )}

      {/* Path 2: Send to web person */}
      {path === "webmaster" && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 space-y-3">
          <div className="grid sm:grid-cols-2 gap-2.5">
            <input
              type="email"
              value={webEmail}
              onChange={(e) => setWebEmail(e.target.value)}
              placeholder="webmaster@agency.com (optional)"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            />
            <input
              type="text"
              value={webNote}
              onChange={(e) => setWebNote(e.target.value)}
              placeholder="Short note (e.g. Switching email to Zinq)"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const url = buildHelperUrl();
                const text = [
                  webEmail ? `To: ${webEmail}` : "",
                  `Please add these DNS records for ${domain.name}:`,
                  webNote ? `Note: ${webNote}` : "",
                  `Helper page: ${url}`,
                ]
                  .filter(Boolean)
                  .join("\n");
                navigator.clipboard.writeText(text);
                setHelperCopied(true);
                setTimeout(() => setHelperCopied(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer"
            >
              {helperCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {helperCopied ? "Copied helper link" : "Copy DNS helper link & note"}
            </button>
            <a
              href={buildHelperUrl()}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-semibold text-[#B4481C] dark:text-[var(--env-accent)] hover:underline"
            >
              Preview helper page
            </a>
          </div>
        </div>
      )}

      {/* Path 3: Manual DNS table + Copy all / Download zone */}
      {path === "manual" && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => copyValue("all-zone", buildZoneFile())}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
            >
              {copiedKey === "all-zone" ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              Copy all as text
            </button>
            <button
              type="button"
              onClick={downloadZoneFile}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              Download .zone
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500">
                <tr>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Host</th>
                  <th className="px-3 py-2">Value</th>
                  <th className="px-3 py-2 text-right">Copy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {records.map((rec, i) => {
                  const key = `${domain.id}-${i}`;
                  return (
                    <tr key={key}>
                      <td className="px-3 py-2 font-mono font-semibold">{rec.type}</td>
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-zinc-300">
                        {rec.host}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700 dark:text-zinc-300 max-w-xs truncate">
                        {rec.priority != null ? `${rec.priority} ` : ""}
                        {rec.value}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => copyValue(key, rec.value)}
                          className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                          title="Copy value"
                        >
                          {copiedKey === key ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-slate-400" />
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
      )}

      {/* Live DNS check pills */}
      {verifyResult?.checks && (
        <div className="flex flex-wrap gap-2">
          {(["mx", "spf", "dkim", "dmarc"] as const).map((k) => {
            const c = verifyResult.checks![k];
            return (
              <span
                key={k}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold ${
                  c.ok
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300"
                }`}
              >
                {k.toUpperCase()}: {c.ok ? "OK" : "MISSING"}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
