"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Zap,
  Send,
  ListChecks,
  Copy,
  Check,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Circle,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  UserPlus,
  Loader2,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import {
  summarizeDns,
  setupProgress,
  nextRecordToFix,
  buildDnsZoneFile,
  type DnsLookups,
  type RecordStatus,
  sendingStateFor,
} from "@/lib/mail/domain-setup";
import { DnsStepWizard } from "./DnsStepWizard";
import { sendRequest, showErrorNotice } from "@/lib/client-request";

interface DnsSetupCardProps {
  domain: DomainSummary;
  onVerified?: () => void;
  verifyResult?: {
    verified: boolean;
    checks?: DnsLookups;
    sendingStatus?: string | null;
  };
  verifying?: boolean;
  /** Runs a live DNS check. When it returns a promise we wait for it. */
  /** Resolves to false when the check itself could not run. */
  onVerify?: () => Promise<boolean>;
  /** The console already shows the domain name and status above the card. */
  hideTitle?: boolean;
  /** Shown once the domain is live, so the next step is one click away. */
  onCreateMailbox?: () => void;
}

type SetupPath = "auto" | "webmaster" | "manual";

type ConnectPlan =
  | { mode: "domain-connect"; provider: string; applyUrl: string }
  | { mode: "cloudflare-token"; provider: string; dnsUrl: string | null }
  | { mode: "manual"; provider: string | null; dnsUrl: string | null; reason: string };

/** Automatic re-checks while the page is open: every 30 seconds for 10 minutes. */
const AUTO_CHECK_EVERY_MS = 30_000;
const AUTO_CHECK_LIMIT = 20;

const btnQuiet =
  "inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-full border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[var(--env-text)] hover:bg-[var(--env-row-hover)] text-[12.5px] font-medium transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
const btnMain =
  "inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full sl-btn-primary text-[13px] font-medium transition cursor-pointer disabled:opacity-50";
const fieldCls =
  "w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[13px] text-[var(--env-text)] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/20 focus:border-[var(--env-accent)] transition";
const fieldLabel = "block text-xs font-medium text-[var(--env-muted)] mb-1.5";
const green = "text-[var(--env-success)]";
const amber = "text-[var(--env-warning)]";

export function DnsSetupCard({
  domain,
  verifyResult,
  verifying,
  onVerify,
  onVerified,
  hideTitle,
  onCreateMailbox,
}: DnsSetupCardProps) {
  const t = useTranslations("domains");
  const locale = useLocale();
  const verified = Boolean(domain.verified);
  const [startedUnverified] = useState(!verified);
  const justVerified = startedUnverified && verified;

  const [chosenPath, setChosenPath] = useState<SetupPath | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [stepId, setStepId] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [cfZoneId, setCfZoneId] = useState("");
  const [cfToken, setCfToken] = useState("");
  const [cfRunning, setCfRunning] = useState(false);
  const [cfStatus, setCfStatus] = useState("");

  const [webEmail, setWebEmail] = useState("");
  const [webNote, setWebNote] = useState("");
  const [helperCopied, setHelperCopied] = useState(false);
  const [helperSending, setHelperSending] = useState(false);
  const [helperStatus, setHelperStatus] = useState("");

  const [plan, setPlan] = useState<ConnectPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(!verified);
  const [planError, setPlanError] = useState("");
  const [showCfForm, setShowCfForm] = useState(false);
  const [waitingForProvider, setWaitingForProvider] = useState(false);
  const [checkedAt, setCheckedAt] = useState("");
  // The newest answer wins: a check returns the sending state before the list reloads.
  const sendingStatus = verifyResult && "sendingStatus" in verifyResult ? verifyResult.sendingStatus : domain.sendingStatus;
  const sending = sendingStateFor({ verified, sendingStatus });
  // Nothing is left to wait for once mail arrives and sending is confirmed.
  const settled = verified && sending === "ready";
  const [autoOn, setAutoOn] = useState(!settled);

  const records = domain.dnsRecords || [];
  const statuses = summarizeDns(verifyResult?.checks, records, domain.dkim_selector || "zinq", sendingStatus);
  const { done, total } = setupProgress(statuses);
  const toFix = nextRecordToFix(statuses);
  const checkedOnce = Boolean(verifyResult?.checks);
  const mx = statuses.find((s) => s.id === "mx");
  // A confirmed domain can still lose its mail record later, or keep the old provider's.
  const mxBad = checkedOnce && (mx?.state === "wrong" || mx?.state === "missing");

  // With no one-click option at this provider, start on the copy-and-paste guide.
  const path: SetupPath = chosenPath ?? (plan?.mode === "manual" ? "manual" : "auto");

  // Always call the latest onVerify without restarting the timers below.
  const verifyRef = useRef(onVerify);
  const busyRef = useRef(false);
  const ticksRef = useRef(0);
  useEffect(() => {
    verifyRef.current = onVerify;
  }, [onVerify]);

  const runCheck = useCallback(async (askedByUser = false) => {
    if (!verifyRef.current || busyRef.current) return;
    busyRef.current = true;
    try {
      if (!(await verifyRef.current())) {
        // The automatic checks simply try again later.
        if (askedByUser) showErrorNotice(t("couldNotCheckDomain"));
        return;
      }
      setCheckedAt(new Date().toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }));
    } finally {
      busyRef.current = false;
    }
  }, [locale, t]);

  // Check once as soon as the card opens, so the checklist is never empty.
  useEffect(() => {
    const t = setTimeout(() => void runCheck(), 0);
    return () => clearTimeout(t);
  }, [domain.id, runCheck]);

  // Keep checking while the customer is adding records: on a timer and when
  // they come back to this tab. Stops when the domain can receive and send, or after 10 minutes.
  useEffect(() => {
    if (settled || !autoOn) return;
    const onFocus = () => void runCheck();
    window.addEventListener("focus", onFocus);
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      ticksRef.current += 1;
      if (ticksRef.current >= AUTO_CHECK_LIMIT) setAutoOn(false);
      void runCheck();
    }, AUTO_CHECK_EVERY_MS);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [settled, autoOn, runCheck]);

  function checkNow() {
    ticksRef.current = 0;
    setAutoOn(true);
    void runCheck(true);
  }

  // Find the DNS provider as soon as the setup card opens.
  useEffect(() => {
    if (verified) return;
    let cancelled = false;
    fetch(`/api/domains/${domain.id}/domain-connect`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const p = data as ConnectPlan;
        setPlan(p);
        if (p.mode === "cloudflare-token") setShowCfForm(true);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setPlanLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [domain.id, verified]);

  async function connectAutomatically() {
    if (plan?.mode === "domain-connect") {
      window.open(plan.applyUrl, "_blank", "noopener");
      setWaitingForProvider(true);
      checkNow();
      return;
    }
    // Open the tab now, while the click still counts: browsers (Safari above
    // all) block a window opened after waiting for the network.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    let usedTab = false;
    setPlanLoading(true);
    setPlanError("");
    try {
      const res = await fetch(`/api/domains/${domain.id}/domain-connect`);
      const data = await res.json();
      if (!res.ok) {
        setPlanError(data.error || t("lookupProviderFailed"));
        return;
      }
      setPlan(data as ConnectPlan);
      if (data.mode === "domain-connect") {
        if (tab) {
          tab.location.href = data.applyUrl;
          usedTab = true;
        }
        setWaitingForProvider(true);
        checkNow();
      } else if (data.mode === "cloudflare-token") {
        setShowCfForm(true);
      }
    } catch {
      setPlanError(t("lookupProviderRetry"));
    } finally {
      if (tab && !usedTab) tab.close();
      setPlanLoading(false);
    }
  }

  function copyValue(key: string, val: string) {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 1800);
  }

  function downloadZoneFile() {
    const blob = new Blob([buildDnsZoneFile(domain.name, records)], { type: "text/plain;charset=utf-8" });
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

  // Email the helper link to the web person from Zinq Mail; replies go to this admin.
  async function sendHelperEmail() {
    setHelperSending(true);
    setHelperStatus("");
    const res = await fetch(`/api/domains/${domain.id}/helper-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: webEmail.trim(), note: webNote.trim(), url: buildHelperUrl() }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setHelperSending(false);
    setHelperStatus(
      res?.ok
        ? t("helperEmailSent", { email: webEmail.trim() })
        : data?.error || t("helperEmailFailed")
    );
  }

  async function pushToCloudflare(e: React.FormEvent) {
    e.preventDefault();
    setCfRunning(true);
    setCfStatus("");
    try {
      const res = await sendRequest(`/api/domains/${domain.id}/cloudflare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zoneId: cfZoneId, apiToken: cfToken }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setCfStatus(t("cfAllAdded"));
        setCfToken("");
        checkNow();
        onVerified?.();
      } else {
        const firstErr = data.results?.find((r: { ok: boolean; detail?: string }) => !r.ok)?.detail;
        setCfStatus(data.error || firstErr || t("cfSomeFailed"));
      }
    } catch {
      setCfStatus(t("cfUnreachable"));
    } finally {
      setCfRunning(false);
    }
  }

  function showRecord(id: string) {
    // Before the domain is live the guide is always on screen; afterwards it is folded away.
    if (verified) setShowSetup(true);
    setChosenPath("manual");
    setStepId(id);
  }

  /* ---------- pieces ---------- */

  const headline = verified
    ? mxBad
      ? mx?.state === "missing"
        ? t("headlineConfirmedMissingMx", { domain: domain.name })
        : t("headlineConfirmedWrongMx", { domain: domain.name })
      : sending === "waiting"
      ? t("headlineReceivingNeedsSending", { domain: domain.name })
      : justVerified
      ? t("headlineJustLive", { domain: domain.name })
      : t("headlineLive", { domain: domain.name })
    : !checkedOnce
    ? t("headlineChecking", { domain: domain.name })
    : done === 0
    ? t("headlineAddRecords", { total, domain: domain.name })
    : done === total
    ? t("headlineAllFound")
    : t("headlineProgress", { done, total, remaining: total - done });

  const subline = verified
    ? mxBad
      ? mx?.state === "missing"
        ? t("sublineMissingMx", { domain: domain.name })
        : mx?.detail
      : sending === "waiting"
      ? t("sublineWaitingSending", { domain: domain.name })
      : t("sublineLive", { domain: domain.name })
    : toFix && (toFix.state === "wrong" || toFix.state === "extra")
    ? t("sublineNeedsChange")
    : t("sublinePropagation");

  const phases: Array<{ label: string; fill: number }> = [
    { label: t("phaseDomainAdded"), fill: 1 },
    { label: checkedOnce ? t("phaseRecordsCount", { done, total }) : t("phaseRecords"), fill: verified ? 1 : total ? done / total : 0 },
    { label: t("phaseMailLive"), fill: verified ? 1 : 0 },
  ];

  const checkButton = onVerify && (
    <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0 sm:justify-end">
      <span className="text-[12px] text-[var(--env-muted)]" aria-live="polite">
        {verifying
          ? t("checkingNow")
          : checkedAt
          ? !verified && autoOn
            ? t("checkedAtSoon", { time: checkedAt })
            : t("checkedAt", { time: checkedAt })
          : ""}
      </span>
      <button type="button" onClick={checkNow} disabled={verifying} className={btnQuiet}>
        <RefreshCw className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`} />
        {t("checkNow")}
      </button>
    </div>
  );

  function statusIcon(row: RecordStatus) {
    if (row.state === "ok") return <CheckCircle2 className={`h-[18px] w-[18px] ${green}`} />;
    if (row.state === "unknown") {
      return verifying && !checkedOnce ? (
        <Loader2 className="h-[18px] w-[18px] animate-spin text-[var(--env-muted)]" />
      ) : (
        <Circle className="h-[18px] w-[18px] text-[var(--env-muted)] opacity-50" />
      );
    }
    return <AlertCircle className={`h-[18px] w-[18px] ${amber}`} />;
  }

  const checklist = (
    <ul className="border-y border-[var(--env-border-subtle)] divide-y divide-[var(--env-border-subtle)]" aria-label={t("dnsChecklistAria")}>
      {statuses.map((row) => {
        const needsWork = row.state === "missing" || row.state === "wrong" || row.state === "extra";
        const long = row.state === "wrong" || row.state === "extra";
        return (
          <li key={row.id} className="flex items-start gap-3 py-3">
            <span className="mt-0.5 shrink-0">
              {statusIcon(row)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[13.5px] font-medium text-[var(--env-text)]">{row.title}</span>
                <span className="text-[12px] text-[var(--env-muted)]">{row.label}</span>
              </div>
              {long && <p className={`mt-0.5 text-[12.5px] ${amber}`}>{row.detail}</p>}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {!long && (
                <span
                  className={`text-[12.5px] whitespace-nowrap ${
                    row.state === "ok" ? green : row.state === "missing" ? amber : "text-[var(--env-muted)]"
                  }`}
                >
                  {row.state === "unknown" && verifying && !checkedOnce ? t("checkingShort") : row.detail}
                </span>
              )}
              {(needsWork || (row.optional && row.state !== "ok")) && (
                <button
                  type="button"
                  onClick={() => showRecord(row.id)}
                  className="inline-flex items-center gap-0.5 text-[12.5px] font-medium text-[var(--env-text)] hover:underline cursor-pointer"
                >
                  {needsWork ? t("fix") : t("show")}
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );

  const options: Array<{ id: SetupPath; icon: React.ElementType; title: string; text: string; badge?: string }> = [
    {
      id: "auto",
      icon: Zap,
      title: t("optAutoTitle"),
      text:
        plan?.mode === "manual"
          ? t("optAutoManualText", { provider: plan.provider || t("yourDnsProvider") })
          : plan?.mode === "domain-connect" || plan?.mode === "cloudflare-token"
          ? t("optAutoFoundText", { provider: plan.provider })
          : t("optAutoDefaultText"),
      badge: plan?.mode === "manual" ? undefined : t("badgeFastest"),
    },
    {
      id: "manual",
      icon: ListChecks,
      title: t("optManualTitle"),
      text: t("optManualText"),
      badge: plan?.mode === "manual" ? t("badgeBestForYou") : undefined,
    },
    {
      id: "webmaster",
      icon: Send,
      title: t("optWebmasterTitle"),
      text: t("optWebmasterText"),
    },
  ];

  const setup = (
    <div className="space-y-4">
      <div>
        <p className="text-[13px] font-medium text-[var(--env-text)]">{t("howToAddTitle")}</p>
        <div className="mt-2.5 grid sm:grid-cols-3 gap-2.5" role="radiogroup" aria-label={t("howToAddAria")}>
          {options.map((o) => {
            const on = path === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setChosenPath(o.id)}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                  on
                    ? "border-[var(--env-text)] bg-[var(--env-row-hover)]"
                    : "border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--env-text)]">
                    <o.icon className="h-4 w-4 text-[var(--env-muted)]" strokeWidth={1.75} />
                    {o.title}
                  </span>
                  {o.badge && (
                    <span className="px-1.5 py-0.5 rounded-md text-[12px] font-medium bg-[var(--sl-muted)] text-[var(--env-muted)] whitespace-nowrap">
                      {o.badge}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[12px] leading-[1.45] text-[var(--env-muted)]">{o.text}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Add them for me */}
      {path === "auto" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-[var(--env-text)] max-w-lg">
              {planLoading && !plan
                ? t("findingDnsManager", { domain: domain.name })
                : plan?.mode === "domain-connect"
                ? t("providerCanAdd", { provider: plan.provider })
                : plan?.mode === "cloudflare-token"
                ? t("usesCloudflare", { domain: domain.name })
                : plan?.mode === "manual"
                ? t("manualTakesFiveMin", { reason: plan.reason })
                : t("autoDefaultDesc")}
            </p>
            {(!plan || plan.mode === "domain-connect") && (
              <button type="button" onClick={connectAutomatically} disabled={planLoading} className={btnMain}>
                {planLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                {planLoading
                  ? t("findingProvider")
                  : plan?.mode === "domain-connect"
                  ? t("connectProvider", { provider: plan.provider })
                  : t("connectAuto")}
              </button>
            )}
          </div>

          {planError && (
            <p role="alert" className="text-[12.5px] text-[var(--env-danger)]">
              {planError}
            </p>
          )}

          {plan?.mode === "domain-connect" && waitingForProvider && !verified && (
            <div role="status" className="flex items-start gap-2.5 px-3.5 py-3 rounded-xl bg-[var(--env-row-hover)] text-[12.5px] text-[var(--env-text)]">
              <Loader2 className="h-4 w-4 mt-0.5 shrink-0 animate-spin text-[var(--env-muted)]" />
              <div className="space-y-1">
                <p>{t("providerWindowOpened", { provider: plan.provider })}</p>
                <a
                  href={plan.applyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium underline"
                >
                  {t("openProviderLink", { provider: plan.provider })} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}

          {plan?.mode === "manual" && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setChosenPath("manual")} className={btnMain}>
                <ListChecks className="h-4 w-4" />
                {t("optManualTitle")}
              </button>
              {plan.dnsUrl && (
                <a href={plan.dnsUrl} target="_blank" rel="noopener noreferrer" className={`${btnQuiet} h-9`}>
                  {t("openProviderDns", { provider: plan.provider || "" })} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}

          {showCfForm ? (
            <form onSubmit={pushToCloudflare} className="space-y-3 pt-1">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`cf-zone-${domain.id}`} className={fieldLabel}>
                    {t("cfZoneId")}
                  </label>
                  <input
                    id={`cf-zone-${domain.id}`}
                    required
                    value={cfZoneId}
                    onChange={(e) => setCfZoneId(e.target.value.trim())}
                    placeholder={t("cfZonePlaceholder")}
                    className={`${fieldCls} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor={`cf-token-${domain.id}`} className={fieldLabel}>
                    {t("cfApiToken")}
                  </label>
                  <input
                    id={`cf-token-${domain.id}`}
                    required
                    type="password"
                    autoComplete="off"
                    value={cfToken}
                    onChange={(e) => setCfToken(e.target.value.trim())}
                    placeholder={t("cfTokenPlaceholder")}
                    className={`${fieldCls} font-mono`}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12px] text-[var(--env-muted)] max-w-md">
                  {t("cfUsedOnce", { count: records.length })}{" "}
                  <a
                    href="https://dash.cloudflare.com/profile/api-tokens"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-[var(--env-text)] underline"
                  >
                    {t("cfCreateToken")}
                  </a>
                </p>
                <button type="submit" disabled={cfRunning} className={btnMain}>
                  {cfRunning && <Loader2 className="h-4 w-4 animate-spin" />}
                  {cfRunning ? t("cfAddingRecords") : t("cfAddRecords")}
                </button>
              </div>
              {cfStatus && (
                <p role="status" className="text-[12.5px] text-[var(--env-text)]">
                  {cfStatus}
                </p>
              )}
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowCfForm(true)}
              className="text-[12px] text-[var(--env-muted)] underline cursor-pointer"
            >
              {t("cfUseTokenLink")}
            </button>
          )}
        </div>
      )}

      {/* Ask someone else */}
      {path === "webmaster" && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`web-email-${domain.id}`} className={fieldLabel}>
                {t("theirEmail")}
              </label>
              <input
                id={`web-email-${domain.id}`}
                type="email"
                value={webEmail}
                onChange={(e) => setWebEmail(e.target.value)}
                placeholder={t("theirEmailPlaceholder")}
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor={`web-note-${domain.id}`} className={fieldLabel}>
                {t("noteForThem")}
              </label>
              <input
                id={`web-note-${domain.id}`}
                type="text"
                value={webNote}
                onChange={(e) => setWebNote(e.target.value)}
                placeholder={t("noteForThemPlaceholder")}
                className={fieldCls}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={helperSending || !webEmail.trim()}
              onClick={sendHelperEmail}
              title={webEmail.trim() ? t("emailRecordsTitle") : t("enterEmailFirst")}
              className={btnMain}
            >
              {helperSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {helperSending ? t("sending") : t("emailTheRecords")}
            </button>
            <button
              type="button"
              onClick={() => {
                const url = buildHelperUrl();
                const text = [
                  t("helperClipHeader", { domain: domain.name }),
                  webNote ? t("helperClipNote", { note: webNote }) : "",
                  url,
                ]
                  .filter(Boolean)
                  .join("\n");
                navigator.clipboard.writeText(text);
                setHelperCopied(true);
                setTimeout(() => setHelperCopied(false), 2000);
              }}
              className={`${btnQuiet} h-9`}
            >
              {helperCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {helperCopied ? t("linkCopied") : t("copyLinkInstead")}
            </button>
            <a
              href={buildHelperUrl()}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-1 text-[12.5px] font-medium text-[var(--env-text)] hover:underline"
            >
              {t("seeWhatTheyGet")} <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          {helperStatus && (
            <p role="status" className="text-[12.5px] text-[var(--env-muted)]">
              {helperStatus}
            </p>
          )}
        </div>
      )}

      {/* Step by step */}
      {path === "manual" && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] text-[var(--env-muted)]">
              {plan?.provider ? t("dnsManagedAt", { provider: plan.provider }) : ""}
              {t("openDnsAnotherTab")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {plan && plan.mode !== "domain-connect" && plan.dnsUrl && (
                <a href={plan.dnsUrl} target="_blank" rel="noopener noreferrer" className={btnQuiet}>
                  {t("openProviderShort", { provider: plan.provider || "" })} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <button type="button" onClick={() => copyValue("all-zone", buildDnsZoneFile(domain.name, records))} className={btnQuiet}>
                {copiedKey === "all-zone" ? <Check className={`h-3.5 w-3.5 ${green}`} /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === "all-zone" ? t("copied") : t("copyAll")}
              </button>
              <button type="button" onClick={downloadZoneFile} className={btnQuiet} title={t("zoneFileTitle")}>
                <Download className="h-3.5 w-3.5" />
                {t("zoneFile")}
              </button>
            </div>
          </div>

          <DnsStepWizard
            domain={domain}
            checks={verifyResult?.checks}
            statuses={statuses}
            stepId={stepId}
            onStepId={setStepId}
            verifying={verifying}
            onVerify={checkNow}
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {!hideTitle && (
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] font-semibold text-[var(--env-text)]">{domain.name}</h3>
          <span
            className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[12px] font-medium ${
              verified ? `bg-[var(--env-success)]/10 ${green}` : `bg-[var(--env-warning)]/10 ${amber}`
            }`}
          >
            {verified ? t("statusReceiving") : t("statusNeedsDns")}
          </span>
        </div>
      )}

      {/* Where things stand */}
      <div className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1 max-w-2xl">
            {verified && (
              <span
                className={`mt-0.5 h-9 w-9 shrink-0 grid place-items-center rounded-full ${
                  mxBad ? "bg-[var(--env-warning)]/10" : "bg-[var(--env-success)]/10"
                }`}
              >
                {mxBad ? (
                  <AlertCircle className={`h-[18px] w-[18px] ${amber}`} />
                ) : (
                  <CheckCircle2 className={`h-[18px] w-[18px] ${green}`} />
                )}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--env-text)]" role="status">
                {headline}
              </p>
              <p className="mt-1 text-[13px] leading-[1.5] text-[var(--env-muted)]">{subline}</p>
            </div>
          </div>
          {checkButton}
        </div>

        {!verified && (
          <ol className="grid grid-cols-3 gap-2" aria-label={t("setupProgressAria")}>
            {phases.map((p) => (
              <li key={p.label}>
                <div className="h-1.5 rounded-full bg-[var(--sl-muted)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--env-success)] transition-[width] duration-500"
                    style={{ width: `${Math.round(p.fill * 100)}%` }}
                  />
                </div>
                <p className={`mt-1.5 text-[12px] ${p.fill >= 1 ? "text-[var(--env-text)] font-medium" : "text-[var(--env-muted)]"}`}>
                  {p.label}
                </p>
              </li>
            ))}
          </ol>
        )}

        {verified && onCreateMailbox && !mxBad && (
          <div className="flex flex-wrap items-center gap-2 pl-12">
            <button type="button" onClick={onCreateMailbox} className={justVerified ? btnMain : `${btnQuiet} h-9`}>
              <UserPlus className="h-4 w-4" />
              {justVerified ? t("createMailboxAt", { domain: domain.name }) : t("createMailbox")}
            </button>
          </div>
        )}
      </div>

      {checklist}

      {sendingStatus === "error" && (
        <div className="rounded-lg border border-[var(--env-card-border)] bg-[var(--env-row-hover)] px-4 py-3 text-[13px] leading-[1.5] text-[var(--env-muted)]" role="status">
          <p>
            <span className="font-medium text-[var(--env-text)]">{t("sendingRecordPreparingTitle")}</span>{" "}
            {t("sendingRecordPreparingBody")}
          </p>
          {domain.sendingIssue && (
            <p className="mt-1.5 text-[12.5px]">
              <span className="font-medium text-[var(--env-text)]">{t("platformAdminOnly")}</span>{" "}
              {domain.sendingIssue}
            </p>
          )}
        </div>
      )}

      {verified ? (
        <div className="space-y-4">
          <button
            type="button"
            aria-expanded={showSetup}
            onClick={() => setShowSetup((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--env-text)] cursor-pointer hover:underline"
          >
            <ChevronDown className={`h-4 w-4 text-[var(--env-muted)] transition ${showSetup ? "rotate-180" : ""}`} />
            {showSetup ? t("hideDnsRecords") : t("viewDnsRecords")}
          </button>
          {showSetup && setup}
        </div>
      ) : (
        setup
      )}
    </div>
  );
}
