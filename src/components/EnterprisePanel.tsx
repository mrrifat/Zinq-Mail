"use client";

import React, { useEffect, useState } from "react";
import { ZinqSelect } from "./ZinqSelect";
import {
  ShieldCheck,
  FileText,
  Lock,
  KeyRound,
  Download,
} from "lucide-react";
import { sendRequest } from "@/lib/client-request";
import { AuditLogCard, type AuditRow } from "./AuditLogCard";
import { SecurityReportCard, type SecurityReport, type SignInRiskRow } from "./SecurityReportCard";

interface EeStatusPayload {
  status: {
    active: boolean;
    plan: "community" | "pro" | "enterprise";
    reason?: string;
    planEnded?: boolean;
    license?: {
      org: string;
      tier: string;
      maxSeats: number;
      expiresAt: string;
    };
  };
  /** Without a plan for it: what is still on and can be turned off. */
  stillOn?: { legalHold: boolean; sso: boolean; canTurnOffSso: boolean };
  report?: SecurityReport;
  signInRisks?: SignInRiskRow[];
  auditLogs?: AuditRow[];
  auditTotal?: number;
  retention?: {
    retain_days: number;
    auto_delete: boolean;
    legal_hold_enabled: boolean;
    legal_hold_emails: string[];
  };
  sso?: {
    provider: "oidc" | "saml";
    issuer_url: string;
    client_id: string;
    client_secret: string;
    sso_login_url: string;
    certificate_pem: string;
    enforce_sso: boolean;
    enabled: boolean;
  };
  ssoAddresses?: { saml: string; oidcRedirect: string };
}

/** An address the owner copies into their login provider. */
function CopyRow({ label, value, onCopied }: { label: string; value: string; onCopied: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="w-full sm:w-40 shrink-0 text-[var(--env-muted)]">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded-lg bg-[var(--sl-muted)] px-2 py-1.5 font-mono">{value}</code>
      <button
        type="button"
        onClick={() => void navigator.clipboard.writeText(value).then(onCopied)}
        aria-label={`Copy: ${label}`}
        className="px-2.5 py-1.5 rounded-lg border border-[var(--env-card-border)] font-semibold cursor-pointer"
      >
        Copy
      </button>
    </div>
  );
}

export function EnterprisePanel({
  onNotify,
  edition,
  onSeePlans,
}: {
  onNotify: (msg: string) => void;
  edition?: string;
  onSeePlans?: () => void;
}) {
  const [data, setData] = useState<EeStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const [retainDays, setRetainDays] = useState(365);
  const [autoDelete, setAutoDelete] = useState(false);
  /** How many emails the new limit deletes right away; shown before saving. */
  const [deleteCount, setDeleteCount] = useState<number | null>(null);
  const [legalHoldEnabled, setLegalHoldEnabled] = useState(false);
  const [legalHoldEmails, setLegalHoldEmails] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportEmail, setExportEmail] = useState("");
  const [exportReason, setExportReason] = useState("");
  const [exporting, setExporting] = useState(false);

  const [ssoProvider, setSsoProvider] = useState<"oidc" | "saml">("oidc");
  const [issuerUrl, setIssuerUrl] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [ssoLoginUrl, setSsoLoginUrl] = useState("");
  const [certificatePem, setCertificatePem] = useState("");
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [enforceSso, setEnforceSso] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/ee/status")
      .then((r) => r.json())
      .then((d: EeStatusPayload) => {
        if (!active) return;
        setData(d);
        if (d.retention) {
          setRetainDays(d.retention.retain_days);
          setAutoDelete(d.retention.auto_delete);
          setLegalHoldEnabled(d.retention.legal_hold_enabled);
          setLegalHoldEmails((d.retention.legal_hold_emails || []).join(", "));
        }
        if (d.sso) {
          setSsoProvider(d.sso.provider);
          setIssuerUrl(d.sso.issuer_url);
          setClientId(d.sso.client_id);
          setClientSecret(d.sso.client_secret);
          setSsoLoginUrl(d.sso.sso_login_url);
          setCertificatePem(d.sso.certificate_pem);
          setSsoEnabled(d.sso.enabled);
          setEnforceSso(d.sso.enforce_sso);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveRetention(e: React.FormEvent | null, confirmed = false) {
    e?.preventDefault();
    const emails = legalHoldEmails
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await sendRequest("/api/ee/retention", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        retainDays,
        autoDelete,
        confirmed,
        legalHoldEnabled,
        legalHoldEmails: emails,
      }),
    });
    const out = await res.json();
    if (out.needsConfirm) {
      setDeleteCount(Number(out.affected) || 0);
      return;
    }
    setDeleteCount(null);
    if (!res.ok) {
      onNotify(out.error || "Failed to save retention policy");
      return;
    }
    onNotify("Retention & legal hold policy saved");
  }

  async function exportMailbox() {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await sendRequest("/api/ee/retention", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: exportEmail, reason: exportReason }),
      });
      if (!res.ok) {
        const out = await res.json().catch(() => ({}));
        onNotify(out.error || "Export failed");
        return;
      }
      const { url, count } = (await res.json()) as { url: string; count: number };
      const a = document.createElement("a");
      a.href = url;
      a.download = "";
      a.click();
      setExportOpen(false);
      setExportReason("");
      onNotify(
        `Downloading ${Number(count).toLocaleString()} emails. The export is recorded in the audit log and the person's security log.`
      );
    } finally {
      setExporting(false);
    }
  }

  async function turnOff(what: "legalHold" | "sso") {
    const res = await sendRequest(what === "sso" ? "/api/ee/sso" : "/api/ee/retention", { method: "DELETE" });
    if (!res.ok) {
      const out = await res.json().catch(() => ({}));
      onNotify(out.error || "Could not turn it off");
      return;
    }
    setData((d) => (d?.stillOn ? { ...d, stillOn: { ...d.stillOn, [what]: false } } : d));
    onNotify(what === "sso" ? "Company sign-in is off. Everyone uses their Zinq Mail password again." : "Legal hold lifted");
  }

  async function saveSso(e: React.FormEvent) {
    e.preventDefault();
    const res = await sendRequest("/api/ee/sso", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: ssoProvider,
        issuerUrl,
        clientId,
        clientSecret,
        ssoLoginUrl,
        certificatePem,
        enforceSso,
        enabled: ssoEnabled,
      }),
    });
    const out = await res.json();
    if (!res.ok) {
      onNotify(out.error || "Failed to save SSO config");
      return;
    }
    onNotify("SSO configuration saved");
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-xs text-[var(--env-muted)]">
        Loading Enterprise status...
      </div>
    );
  }

  if (!data?.status.active) {
    const features = [
      ["Single sign-on", "People sign in with your company login, for example Okta or Microsoft Entra (SAML or OIDC)."],
      ["Full audit log", "Every admin change, who did it and when, all the way back and as a CSV download."],
      ["Retention and legal hold", "Keep mail for a set time, and stop it from being deleted during a dispute."],
      ["Security reports", "2FA coverage, risky sign-ins and storage per mailbox."],
    ];
    const ended = Boolean(data?.status.planEnded);
    const stillOn = data?.stillOn;
    const leftovers = [
      stillOn?.legalHold && {
        what: "legalHold" as const,
        title: "Legal hold is still on",
        text: "Held mail and mailboxes can't be deleted until you lift it. You can only turn it on again with a plan that includes it.",
        button: "Lift legal hold",
      },
      stillOn?.sso && {
        what: "sso" as const,
        title: "Company sign-in is still on",
        text: "It keeps working so people can read their mail. If you turn it off, they sign in with their Zinq Mail password.",
        button: stillOn.canTurnOffSso ? "Turn off" : "",
      },
    ].filter((x) => !!x);
    return (
      <div className="space-y-4">
        {leftovers.map((x) => (
          <div
            key={x.what}
            className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0 max-w-xl">
              <h2 className="text-[15px] font-semibold">{x.title}</h2>
              <p className="mt-1 text-[13px] text-[var(--env-muted)]">{x.text}</p>
            </div>
            {x.button && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`${x.button}? ${x.text}`)) void turnOff(x.what);
                }}
                className="h-10 px-4 rounded-full border border-[var(--env-card-border)] text-[13px] font-semibold cursor-pointer"
              >
                {x.button}
              </button>
            )}
          </div>
        ))}
        <div className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)]">
          <div className="p-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--env-border-subtle)]">
            <div className="flex items-center gap-3">
              <span className="h-10 w-10 rounded-xl bg-[var(--sl-muted)] grid place-items-center">
                <Lock className="h-5 w-5 text-[var(--env-muted)]" strokeWidth={1.75} />
              </span>
              <div>
                <h2 className="text-[17px] font-semibold">{ended ? "Your plan has ended" : "Not included in your plan"}</h2>
                <p className="text-[13px] text-[var(--env-muted)]">
                  {ended
                    ? "Choose a plan to use these again. Your settings are kept until then."
                    : edition === "cloud"
                    ? "These come with the Scale and Enterprise plans."
                    : "Self-hosted servers turn these on with a Zinq Enterprise license key (ZINQ_EE_LICENSE_KEY)."}
                </p>
              </div>
            </div>
            {edition === "cloud" && onSeePlans && (
              <button
                type="button"
                onClick={onSeePlans}
                className="inline-flex items-center h-10 px-4 rounded-full bg-[var(--env-accent)] hover:bg-[var(--env-accent-hover)] text-[var(--env-text)] text-[13px] font-semibold cursor-pointer"
              >
                See plans
              </button>
            )}
          </div>
          <ul className="grid sm:grid-cols-2">
            {features.map(([title, text]) => (
              <li key={title} className="p-5 border-b sm:odd:border-r border-[var(--env-border-subtle)]">
                <div className="text-[14px] font-semibold">{title}</div>
                <p className="mt-1 text-[13px] text-[var(--env-muted)]">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* License Banner */}
      <div className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="h-9 w-9 rounded-full sl-btn-primary grid place-items-center">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <div className="text-sm font-bold capitalize">
              Zinq {data.status.plan} License Active
            </div>
            <div className="text-xs text-[var(--env-muted)]">
              {data.status.license
                ? `${data.status.license.org} · Expires ${data.status.license.expiresAt.slice(0, 10)}`
                : "Included with Zinq Cloud plan"}
            </div>
          </div>
        </div>
      </div>

      {data.report && <SecurityReportCard report={data.report} risks={data.signInRisks || []} />}

      {/* SAML / OIDC SSO */}
      <form
        onSubmit={saveSso}
        className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold">
            <KeyRound className="h-4 w-4 text-[var(--env-accent-ink)] dark:text-[var(--env-accent)]" />
            Single Sign-On (OIDC / SAML)
          </div>
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={ssoEnabled}
              onChange={(e) => setSsoEnabled(e.target.checked)}
            />
            Enabled
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <ZinqSelect
            aria-label="SSO provider"
            size="xs"
            value={ssoProvider}
            onChange={(v) => setSsoProvider(v as "oidc" | "saml")}
            options={[
              { value: "oidc", label: "OpenID Connect (OIDC)" },
              { value: "saml", label: "SAML 2.0" },
            ]}
          />
          <label className="flex items-center gap-2 text-xs px-3 py-2">
            <input
              type="checkbox"
              checked={enforceSso}
              onChange={(e) => setEnforceSso(e.target.checked)}
            />
            Enforce SSO for all members
          </label>

          {ssoProvider === "oidc" ? (
            <>
              <input
                value={issuerUrl}
                onChange={(e) => setIssuerUrl(e.target.value)}
                placeholder="Issuer URL (e.g. https://accounts.google.com)"
                className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs font-mono"
              />
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Client ID"
                className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs font-mono"
              />
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder="Client Secret"
                className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs font-mono sm:col-span-2"
              />
            </>
          ) : (
            <>
              <input
                value={ssoLoginUrl}
                onChange={(e) => setSsoLoginUrl(e.target.value)}
                placeholder="Login URL from your provider"
                aria-label="Login URL from your provider"
                className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs font-mono sm:col-span-2"
              />
              <textarea
                value={certificatePem}
                onChange={(e) => setCertificatePem(e.target.value)}
                rows={4}
                spellCheck={false}
                placeholder="Signing certificate from your provider (X.509, starts with -----BEGIN CERTIFICATE-----)"
                aria-label="Signing certificate from your provider"
                className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs font-mono sm:col-span-2"
              />
            </>
          )}
        </div>

        {data.ssoAddresses && (
          <div className="rounded-xl border border-[var(--env-card-border)] p-3 space-y-2">
            <p className="text-[12px] text-[var(--env-muted)]">
              Copy {ssoProvider === "saml" ? "these" : "this"} into your login provider (Okta, Microsoft Entra, Google
              Workspace and others).
            </p>
            {(ssoProvider === "saml"
              ? [
                  ["Reply URL (ACS)", data.ssoAddresses.saml],
                  ["Entity ID and metadata", data.ssoAddresses.saml],
                ]
              : [["Redirect URL", data.ssoAddresses.oidcRedirect]]
            ).map(([label, value]) => (
              <CopyRow key={label} label={label} value={value} onCopied={() => onNotify("Copied")} />
            ))}
          </div>
        )}

        <p className="text-[12px] text-[var(--env-muted)]">
          People use &quot;Sign in with company account&quot; on the sign-in page. The email address your provider sends
          must match their mailbox here. If you enforce it, passwords and passkeys stop working for everyone except
          owners, so you can always get back in. Mail apps then need an app password.
        </p>

        <button
          type="submit"
          className="px-4 py-2 rounded-2xl sl-btn-primary text-xs font-semibold cursor-pointer"
        >
          Save SSO Settings
        </button>
      </form>

      {/* Retention & Legal Hold */}
      <form
        onSubmit={saveRetention}
        className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold">
            <FileText className="h-4 w-4 text-[var(--env-accent-ink)] dark:text-[var(--env-accent)]" />
            Retention &amp; Legal Hold
          </div>
          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export a mailbox
          </button>
        </div>

        {exportOpen && (
          <div className="rounded-xl border border-[var(--env-card-border)] p-3 space-y-2">
            <p className="text-[12px] text-[var(--env-muted)]">
              Owners only. Legal hold must be on and cover this mailbox. You get every email with its attachments,
              deleted mail included, as an MBOX file that mail apps can open. Shared inbox mail is not included, and
              mail locked with zero-knowledge encryption stays locked. The export and your reason are saved in the audit log, and the
              person sees it in their security log.
            </p>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                type="email"
                value={exportEmail}
                onChange={(e) => setExportEmail(e.target.value)}
                placeholder="Mailbox address"
                aria-label="Mailbox address"
                className="w-full px-3 py-2 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs"
              />
              <input
                value={exportReason}
                onChange={(e) => setExportReason(e.target.value)}
                placeholder="Reason, for example a court request reference"
                aria-label="Reason"
                maxLength={500}
                className="w-full px-3 py-2 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={exportMailbox}
                disabled={exporting || !exportEmail.trim() || exportReason.trim().length < 10}
                className="px-3 py-1.5 rounded-full border border-[var(--env-card-border)] text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {exporting ? "Preparing..." : "Download export"}
              </button>
            </div>
          </div>
        )}

        <div className="grid sm:grid-cols-3 gap-3 items-center">
          <div>
            <label className="block text-[12px] text-[var(--env-muted)] mb-1">
              Keep mail for (days)
            </label>
            <input
              type="number"
              min={1}
              max={36500}
              value={retainDays}
              onChange={(e) => {
                setRetainDays(Number(e.target.value));
                setDeleteCount(null);
              }}
              className="w-full px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[12px] text-[var(--env-muted)] mb-1">
              Legal hold mailboxes (comma-separated)
            </label>
            <input
              value={legalHoldEmails}
              onChange={(e) => setLegalHoldEmails(e.target.value)}
              placeholder="finance@company.com, ceo@company.com"
              className="w-full px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs"
            />
          </div>
        </div>

        <label className="flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={autoDelete}
            onChange={(e) => {
              setAutoDelete(e.target.checked);
              setDeleteCount(null);
            }}
          />
          <span>
            Delete older mail automatically
            <span className="block text-[12px] text-[var(--env-muted)]">
              Removes mail older than this from every mailbox and folder, and from shared inboxes. Drafts and mailboxes on
              legal hold are kept. Imported mail counts from its original date. Deleted mail can&apos;t be brought back.
            </span>
          </span>
        </label>

        {deleteCount !== null && (
          <div role="alert" className="rounded-xl border border-[var(--env-danger)]/30 p-3 space-y-2 text-xs">
            <p>
              {deleteCount > 0
                ? `This permanently deletes ${deleteCount.toLocaleString()} emails older than ${retainDays} days, starting within a few minutes. Newer mail follows when it gets that old.`
                : `Nothing is older than ${retainDays} days now. From today, mail is permanently deleted when it gets that old.`}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void saveRetention(null, true)}
                className="px-3 py-1.5 rounded-xl bg-[var(--env-danger-solid)] hover:bg-[var(--env-danger-solid-hover)] text-white font-semibold cursor-pointer"
              >
                Turn on automatic deletion
              </button>
              <button
                type="button"
                onClick={() => setDeleteCount(null)}
                className="px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] font-semibold cursor-pointer"
              >
                Go back
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={legalHoldEnabled}
              onChange={(e) => setLegalHoldEnabled(e.target.checked)}
            />
            Enable Legal Hold (nobody can permanently delete held mail or mailboxes)
          </label>
          <button
            type="submit"
            className="px-4 py-2 rounded-2xl sl-btn-primary text-xs font-semibold cursor-pointer"
          >
            Save Policy
          </button>
        </div>
      </form>

      <AuditLogCard first={data.auditLogs || []} total={data.auditTotal || 0} onNotify={onNotify} />
    </div>
  );
}
