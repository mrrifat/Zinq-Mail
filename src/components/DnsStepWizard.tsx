"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, CheckCircle2, Circle, AlertCircle, RefreshCw } from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import type { RecordStatus } from "@/lib/mail/domain-setup";

type DnsRecord = NonNullable<DomainSummary["dnsRecords"]>[number];
type CheckKey = "mx" | "spf" | "dkim" | "dmarc" | "apps";
type Checks = Partial<Record<CheckKey, { ok: boolean; records: string[]; error?: string }>>;
type DomainsT = ReturnType<typeof useTranslations<"domains">>;

interface Step {
  id: CheckKey | "other";
  label: string;
  title: string;
  why: string;
  tip?: string;
  records: DnsRecord[];
}

function buildSteps(domainName: string, records: DnsRecord[], t: DomainsT): Step[] {
  const isSpf = (r: DnsRecord) => r.type === "TXT" && r.value.startsWith("v=spf1");
  const isDkim = (r: DnsRecord) => /_domainkey(\.|$)/i.test(r.host);
  const isDmarc = (r: DnsRecord) => r.host === "_dmarc";
  const isApps = (r: DnsRecord) => r.type === "SRV";
  const steps: Step[] = [
    {
      id: "mx",
      label: "MX",
      title: t("stepMxTitle"),
      why: t("stepMxWhy", { domain: domainName }),
      tip: t("stepMxTip"),
      records: records.filter((r) => r.type === "MX"),
    },
    {
      id: "spf",
      label: "SPF",
      title: t("stepSpfTitle"),
      why: t("stepSpfWhy", { domain: domainName }),
      tip: t("stepSpfTip"),
      records: records.filter(isSpf),
    },
    {
      id: "dkim",
      label: "DKIM",
      title: t("stepDkimTitle"),
      why: t("stepDkimWhy"),
      tip: t("stepDkimTip"),
      records: records.filter(isDkim),
    },
    {
      id: "dmarc",
      label: "DMARC",
      title: t("stepDmarcTitle"),
      why: t("stepDmarcWhy", { domain: domainName }),
      tip: t("stepDmarcTip"),
      records: records.filter(isDmarc),
    },
  ];
  steps.push({
    id: "apps",
    label: t("stepAppsLabel"),
    title: t("stepAppsTitle"),
    why: t("stepAppsWhy"),
    tip: t("stepAppsTip"),
    records: records.filter(isApps),
  });
  const other = records.filter((r) => r.type !== "MX" && !isSpf(r) && !isDkim(r) && !isDmarc(r) && !isApps(r));
  if (other.length) {
    steps.push({
      id: "other",
      label: t("stepOtherLabel"),
      title: t("stepOtherTitle"),
      why: t("stepOtherWhy"),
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
  const t = useTranslations("domains");
  const steps = buildSteps(domain.name, domain.dnsRecords || [], t);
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
        <div className="text-[12px] text-[var(--env-muted)] mb-1">{label}</div>
        <button
          type="button"
          onClick={() => copy(k, value)}
          title={t("copy")}
          className="group w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-left hover:border-[var(--env-card-border)] cursor-pointer"
        >
          <span className={`${mono ? "font-mono" : ""} text-[12px] text-[var(--env-text)] break-all`}>{value}</span>
          {copied === k ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--env-muted)] group-hover:text-[var(--env-muted)]" />
          )}
        </button>
      </div>
    );
  }

  const status = statusOf(step.id);
  const row = statuses?.find((r) => r.id === step.id);
  const problem = row && (row.state === "wrong" || row.state === "extra") ? row.detail : "";
  const isLast = active >= steps.length - 1;
  const exampleHost = step.records[0].host === "@" ? domain.name : `${step.records[0].host}.${domain.name}`;

  return (
    <div className="rounded-xl border border-[var(--env-card-border)] overflow-hidden">
      {/* Step tabs */}
      <div className="flex overflow-x-auto border-b border-[var(--env-card-border)] bg-[var(--env-row-hover)]">
        {steps.map((s, i) => {
          const st = statusOf(s.id);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(i)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 cursor-pointer ${
                i === active
                  ? "border-[var(--env-accent)] text-[var(--env-text)]"
                  : "border-transparent text-[var(--env-muted)] hover:text-[var(--env-text)]"
              }`}
            >
              {st === "ok" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              ) : st === "missing" ? (
                <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              ) : (
                <Circle className="h-3.5 w-3.5 text-[var(--env-muted)]" />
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
            <div className="text-sm font-semibold text-[var(--env-text)] dark:text-white">{step.title}</div>
            <p className="text-xs text-[var(--env-muted)] mt-1">{step.why}</p>
          </div>
          {status === "ok" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-medium bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> {t("found")}
            </span>
          )}
          {status === "missing" && !problem && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-medium bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300">
              <AlertCircle className="h-3 w-3" /> {t("notFoundYet")}
            </span>
          )}
        </div>

        {problem && (
          <p role="status" className="flex items-start gap-2 px-3 py-2 rounded-xl bg-[var(--env-warning)]/10 text-[12px] text-[var(--env-warning)]">
            <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{problem}</span>
          </p>
        )}

        {step.records.map((r, i) => {
          const k = `${step.id}-${i}`;
          return (
            <div
              key={k}
              className="grid gap-2 sm:grid-cols-[92px_minmax(0,1fr)_minmax(0,2fr)] p-3 rounded-xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)]"
            >
              <CopyField k={`${k}-type`} label={t("fieldType")} value={r.type} />
              <CopyField k={`${k}-host`} label={t("fieldHost")} value={r.host} />
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                {r.type === "SRV" ? (
                  <div className="grid grid-cols-[repeat(3,minmax(0,64px))_minmax(0,1fr)] gap-2">
                    {(["fieldPriority", "fieldWeight", "fieldPort", "fieldTarget"] as const).map((lblKey, j) => (
                      <CopyField key={lblKey} k={`${k}-srv${j}`} label={t(lblKey)} value={r.value.split(/\s+/)[j] || ""} />
                    ))}
                  </div>
                ) : (
                  <CopyField k={`${k}-value`} label={r.type === "CNAME" ? t("fieldPointsTo") : t("fieldValue")} value={r.value} />
                )}
                {r.type === "MX" && r.priority != null && (
                  <CopyField k={`${k}-prio`} label={t("fieldPriority")} value={String(r.priority)} />
                )}
              </div>
            </div>
          );
        })}

        {step.id === "dkim" && domain.sendingStatus === "active" && (
          <p className="text-[12px] text-emerald-700 dark:text-emerald-300">
            {t("dkimConfirmed", { domain: domain.name })}
          </p>
        )}
        {step.id === "dkim" && (domain.sendingStatus === "unverified" || domain.sendingStatus === "pending") && (
          <p className="text-[12px] text-[var(--env-muted)]">
            {t("dkimWaiting")}
          </p>
        )}
        {step.id === "dkim" && domain.sendingStatus === "error" && (
          <p className="text-[12px] text-[var(--env-muted)]">
            {t("dkimError")}
          </p>
        )}

        <p className="text-[12px] text-[var(--env-muted)]">
          {step.tip ? `${step.tip} ` : ""}
          {t.rich("atMeansDomain", {
            domain: domain.name,
            example: exampleHost,
            host: (c) => <span className="font-mono">{c}</span>,
          })}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActive((a) => Math.max(0, a - 1))}
            disabled={active === 0}
            className="px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            {t("back")}
          </button>
          <div className="flex items-center gap-2">
            {onVerify && (
              <button
                type="button"
                onClick={onVerify}
                disabled={verifying}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--env-card-border)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`} />
                {verifying ? t("checking") : t("checkThisStep")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActive((a) => Math.min(steps.length - 1, a + 1))}
              disabled={isLast}
              className="px-4 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold disabled:opacity-40 cursor-pointer hover:bg-[var(--env-row-hover)]"
            >
              {t("nextRecord")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
