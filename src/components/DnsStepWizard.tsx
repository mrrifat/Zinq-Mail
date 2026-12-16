"use client";

import React, { useState } from "react";
import { Check, Copy, CheckCircle2, Circle, AlertCircle, RefreshCw } from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import type { RecordStatus } from "@/lib/mail/domain-setup";

type DnsRecord = NonNullable<DomainSummary["dnsRecords"]>[number];
type CheckKey = "mx" | "spf" | "dkim" | "dmarc" | "apps";
type Checks = Partial<Record<CheckKey, { ok: boolean; records: string[]; error?: string }>>;

interface Step {
  id: CheckKey | "other";
  label: string;
  title: string;
  why: string;
  tip?: string;
  records: DnsRecord[];
}

function buildSteps(domainName: string, records: DnsRecord[]): Step[] {
  const isSpf = (r: DnsRecord) => r.type === "TXT" && r.value.startsWith("v=spf1");
  const isDkim = (r: DnsRecord) => /_domainkey(\.|$)/i.test(r.host);
  const isDmarc = (r: DnsRecord) => r.host === "_dmarc";
  const isApps = (r: DnsRecord) => r.type === "SRV";
  const steps: Step[] = [
    {
      id: "mx",
      label: "MX",
      title: "Receive your email",
      why: `Tells the internet to deliver mail for @${domainName} to Zinq Mail. Without it, nobody can email you here.`,
      tip: "Delete any other MX records, for example from your old email provider, so mail doesn't end up in two places.",
      records: records.filter((r) => r.type === "MX"),
    },
    {
      id: "spf",
      label: "SPF",
      title: "Allow Zinq to send for you",
      why: `Lists the servers allowed to send email as @${domainName}. Receivers check it to spot fakes, so your mail lands in the inbox, not in spam.`,
      tip: "A domain can have only one SPF record. If one starting with v=spf1 is already there, replace it with this one.",
      records: records.filter(isSpf),
    },
    {
      id: "dkim",
      label: "DKIM",
      title: "Sign every email you send",
      why: "Adds a digital signature to your outgoing mail, so receivers can prove it really came from you and wasn't changed on the way.",
      tip: "When there is more than one DKIM record, add each one: they have different names.",
      records: records.filter(isDkim),
    },
    {
      id: "dmarc",
      label: "DMARC",
      title: "Stop people faking your address",
      why: `Tells receivers to put mail that fails the checks above in spam, and sends daily reports to postmaster@${domainName}. Zinq reads those reports for you on the DMARC page.`,
      tip: "If a _dmarc record already exists, replace it with this one.",
      records: records.filter(isDmarc),
    },
  ];
  steps.push({
    id: "apps",
    label: "Mail apps",
    title: "Let mail apps set themselves up (optional)",
    why: "With these, Outlook, Thunderbird and other mail apps find the right server from just the email address and password. Mail works without them, but people would have to type the server settings by hand.",
    tip: "Some providers ask for service and protocol separately: for _imaps._tcp the service is _imaps and the protocol is _tcp (TCP).",
    records: records.filter(isApps),
  });
  const other = records.filter((r) => r.type !== "MX" && !isSpf(r) && !isDkim(r) && !isDmarc(r) && !isApps(r));
  if (other.length) {
    steps.push({
      id: "other",
      label: "Other",
      title: "Point your mail server name",
      why: "Your mail server lives under your own domain, so its name needs an address record.",
      records: other,
    });
  }
  return steps.filter((s) => s.records.length > 0);
}

interface Props {
  domain: DomainSummary;
  checks?: Checks;
  verifying?: boolean;
  onVerify?: () => void;
  /** What the checklist above the wizard concluded, so both say the same thing. */
  statuses?: RecordStatus[];
  /** Open this step (a checklist row was pressed). */
  stepId?: string;
  onStepId?: (id: string) => void;
}

export function DnsStepWizard({ domain, checks, verifying, onVerify, statuses, stepId, onStepId }: Props) {
  const steps = buildSteps(domain.name, domain.dnsRecords || []);
  const [ownActive, setOwnActive] = useState(0);
  const wanted = stepId ? steps.findIndex((s) => s.id === stepId) : -1;
  const active = wanted >= 0 ? wanted : ownActive;
  const setActive = (next: number | ((a: number) => number)) => {
    const n = typeof next === "function" ? next(active) : next;
    setOwnActive(n);
    if (steps[n]) onStepId?.(steps[n].id);
  };
  const [copied, setCopied] = useState("");
  const step = steps[Math.min(active, steps.length - 1)];
  if (!step) return null;

  const statusOf = (id: Step["id"]): "ok" | "missing" | "unknown" => {
    const row = statuses?.find((r) => r.id === id);
    if (row) return row.state === "ok" ? "ok" : row.state === "unknown" ? "unknown" : "missing";
    if (id === "other" || !checks?.[id]) return "unknown";
    if (id === "apps") return checks[id]!.ok ? "ok" : "unknown";
    return checks[id]!.ok ? "ok" : "missing";
  };

  function copy(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(""), 1600);
  }

  function CopyField({ k, label, value, mono = true }: { k: string; label: string; value: string; mono?: boolean }) {
    return (
      <div className="min-w-0">
        <div className="text-[12px] text-slate-400 mb-1">{label}</div>
        <button
          type="button"
          onClick={() => copy(k, value)}
          title="Copy"
          className="group w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] dark:bg-zinc-900 text-left hover:border-slate-300 dark:hover:border-zinc-600 cursor-pointer"
        >
          <span className={`${mono ? "font-mono" : ""} text-[11px] text-slate-800 dark:text-zinc-200 break-all`}>{value}</span>
          {copied === k ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <Copy className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-600" />
          )}
        </button>
      </div>
    );
  }

  const status = statusOf(step.id);
  const row = statuses?.find((r) => r.id === step.id);
  const problem = row && (row.state === "wrong" || row.state === "extra") ? row.detail : "";
  const isLast = active >= steps.length - 1;

  return (
    <div className="rounded-xl border border-[var(--env-card-border)] overflow-hidden">
      {/* Step tabs */}
      <div className="flex overflow-x-auto border-b border-[var(--env-card-border)] bg-slate-50/70 dark:bg-zinc-950/60">
        {steps.map((s, i) => {
          const st = statusOf(s.id);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(i)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 cursor-pointer ${
                i === active
                  ? "border-[#B4481C] dark:border-[var(--env-accent)] text-slate-900 dark:text-white"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200"
              }`}
            >
              {st === "ok" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              ) : st === "missing" ? (
                <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              ) : (
                <Circle className="h-3.5 w-3.5 text-slate-300 dark:text-zinc-600" />
              )}
              <span>
                {i + 1}. {s.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="max-w-xl">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">{step.title}</div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1">{step.why}</p>
          </div>
          {status === "ok" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> Found
            </span>
          )}
          {status === "missing" && !problem && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300">
              <AlertCircle className="h-3 w-3" /> Not found yet
            </span>
          )}
        </div>

        {problem && (
          <p role="status" className="flex items-start gap-2 px-3 py-2 rounded-xl bg-[#A15C07]/10 text-[12px] text-[#8A4E05] dark:text-[#E9A23B]">
            <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{problem}</span>
          </p>
        )}

        {step.records.map((r, i) => {
          const k = `${step.id}-${i}`;
          return (
            <div
              key={k}
              className="grid gap-2 sm:grid-cols-[70px_minmax(0,1fr)_minmax(0,2fr)] p-3 rounded-xl bg-[var(--env-card-bg)] dark:bg-[#0D1014]/60 border border-slate-100 dark:border-zinc-800"
            >
              <CopyField k={`${k}-type`} label="Type" value={r.type} />
              <CopyField k={`${k}-host`} label="Name / Host" value={r.host} />
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                {r.type === "SRV" ? (
                  <div className="grid grid-cols-[repeat(3,minmax(0,64px))_minmax(0,1fr)] gap-2">
                    {(["Priority", "Weight", "Port", "Target"] as const).map((lbl, j) => (
                      <CopyField key={lbl} k={`${k}-srv${j}`} label={lbl} value={r.value.split(/\s+/)[j] || ""} />
                    ))}
                  </div>
                ) : (
                  <CopyField k={`${k}-value`} label={r.type === "CNAME" ? "Points to" : "Value"} value={r.value} />
                )}
                {r.type === "MX" && r.priority != null && (
                  <CopyField k={`${k}-prio`} label="Priority" value={String(r.priority)} />
                )}
              </div>
            </div>
          );
        })}

        {step.id === "dkim" && domain.sendingStatus === "active" && (
          <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
            Our sending service has confirmed these records. Mail you send is signed as @{domain.name}.
          </p>
        )}
        {step.id === "dkim" && (domain.sendingStatus === "unverified" || domain.sendingStatus === "pending") && (
          <p className="text-[11px] text-slate-600 dark:text-zinc-300">
            Our sending service is waiting to see these records. Until then your mail is still sent, signed
            with the Zinq key above.
          </p>
        )}
        {step.id === "dkim" && domain.sendingStatus === "error" && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            The signing key from our sending service isn&apos;t ready for this domain yet. Press
            &quot;Check this step&quot; in a minute and it will appear here.
          </p>
        )}

        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
          {step.tip ? `${step.tip} ` : ""}
          &quot;@&quot; means {domain.name} itself. Some providers want the full name instead, for example{" "}
          <span className="font-mono">
            {step.records[0].host === "@" ? domain.name : `${step.records[0].host}.${domain.name}`}
          </span>
          .
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActive((a) => Math.max(0, a - 1))}
            disabled={active === 0}
            className="px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Back
          </button>
          <div className="flex items-center gap-2">
            {onVerify && (
              <button
                type="button"
                onClick={onVerify}
                disabled={verifying}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`} />
                {verifying ? "Checking..." : "Check this step"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActive((a) => Math.min(steps.length - 1, a + 1))}
              disabled={isLast}
              className="px-4 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold disabled:opacity-40 cursor-pointer hover:bg-[var(--env-row-hover)]"
            >
              Next record
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
