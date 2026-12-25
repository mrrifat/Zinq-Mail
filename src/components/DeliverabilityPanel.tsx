"use client";

import { showDay } from "@/lib/date-display";
import React, { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { RefreshCw, CheckCircle2, AlertTriangle } from "lucide-react";
import { sendRequest } from "@/lib/client-request";

interface DeliverabilityData {
  summary: {
    totalSent: number;
    queuedPending: number;
    queuedDelivered: number;
    queuedFailed: number;
    suppressedCount: number;
  };
  domains: Array<{
    id: string;
    domain: string;
    verified: number;
  }>;
  recentQueue: Array<{
    id: string;
    from_email: string;
    recipient: string;
    subject: string;
    status: string;
    attempts: number;
    max_attempts: number;
    last_error: string;
    last_smtp_code: number;
    next_attempt_at: string;
    created_at: string;
  }>;
}

export function DeliverabilityPanel() {
  return (
    <div className="space-y-5">
      <DeliverabilityReport />
      <BlockedRecipients />
    </div>
  );
}

interface BlockedEntry {
  email: string;
  senderDomain: string;
  reason: "bounce" | "complaint";
  detail: string;
  createdAt: string;
}

function formatDay(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return showDay(d, undefined, locale);
}

/**
 * Addresses we stopped sending to because mail to them bounced as
 * non-existent or the person reported it as spam. Admins can lift a block.
 */
function BlockedRecipients() {
  const t = useTranslations("domains");
  const locale = useLocale();
  const [items, setItems] = useState<BlockedEntry[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/suppressions")
      .then(async (res) => (res.ok ? ((await res.json()) as { items: BlockedEntry[] }) : { items: [] }))
      .then((json) => {
        if (active) setItems(json.items || []);
      })
      .catch(() => {
        if (active) setItems([]);
      });
    return () => {
      active = false;
    };
  }, []);

  async function remove(email: string) {
    setBusy(email);
    setNote(null);
    try {
      const res = await sendRequest("/api/admin/suppressions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        setItems((cur) => (cur || []).filter((e) => e.email !== email));
        setNote(t("suppressionRemoved", { email }));
      } else {
        const json = await res.json().catch(() => ({}));
        setNote(json.error || t("suppressionRemoveFailed"));
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] overflow-hidden">
      <div className="px-5 py-4 border-b border-[var(--env-card-border)]">
        <h3 className="text-sm font-semibold text-[var(--env-text)]">{t("blockedRecipients")}</h3>
        <p className="mt-1 text-xs leading-relaxed text-[var(--env-muted)]">
          {t("blockedRecipientsDesc")}
        </p>
      </div>
      {note && (
        <div role="status" className="px-5 py-2.5 text-xs text-[var(--env-text)] bg-[var(--env-row-hover)] border-b border-[var(--env-card-border)]">
          {note}
        </div>
      )}
      {items === null ? (
        <div className="px-5 py-4 text-xs text-[var(--env-muted)]">{t("loading")}</div>
      ) : items.length === 0 ? (
        <div className="px-5 py-6 text-xs text-[var(--env-muted)]">{t("noBlockedAddresses")}</div>
      ) : (
        <ul className="divide-y divide-[var(--env-border-subtle)]">
          {items.map((e) => (
            <li key={`${e.email}|${e.senderDomain}`} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-[var(--env-text)] truncate">{e.email}</div>
                <div className="mt-0.5 text-xs text-[var(--env-muted)] truncate">
                  {e.reason === "complaint" ? t("reasonComplaint") : t("reasonBounce")}
                  {" · "}
                  {t("fromDomain", { domain: e.senderDomain })}
                  {formatDay(e.createdAt, locale) ? ` · ${formatDay(e.createdAt, locale)}` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void remove(e.email)}
                disabled={busy === e.email}
                title={t("allowMailAgainTitle", { email: e.email })}
                className="self-start sm:self-auto shrink-0 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 py-1.5 text-xs font-medium text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-60 cursor-pointer"
              >
                {busy === e.email ? t("removing") : t("remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DeliverabilityReport() {
  const t = useTranslations("domains");
  const [data, setData] = useState<DeliverabilityData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/deliverability");
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || t("reportUnavailable"));
        setData(null);
        return;
      }
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/deliverability")
      .then(async (res) => ({ ok: res.ok, json: await res.json() }))
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok) {
          setError(json.error || t("reportUnavailable"));
          setData(null);
        } else {
          setData(json);
        }
      })
      .catch(() => {
        if (active) setError(t("reportUnavailable"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-6 text-xs text-[var(--env-muted)]">
        {t("loadingMetrics")}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-6 text-xs text-[var(--env-muted)]">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const cards = [
    { label: t("metricTotalSent"), value: data.summary.totalSent },
    { label: t("metricQueued"), value: data.summary.queuedPending },
    { label: t("metricDelivered"), value: data.summary.queuedDelivered },
    { label: t("metricFailed"), value: data.summary.queuedFailed },
  ];

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 py-1.5 text-xs font-medium cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          {t("refresh")}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-4"
          >
            <div className="text-[12px] font-medium text-[var(--env-muted)]">{c.label}</div>
            <div className="text-xl font-semibold tabular-nums mt-1">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--env-card-border)] text-xs font-semibold">
          {t("domainHealthTitle")}
        </div>
        {data.domains.length === 0 ? (
          <div className="p-5 text-xs text-[var(--env-muted)]">{t("noDomainsConfigured")}</div>
        ) : (
          <div className="divide-y divide-[var(--env-border-subtle)]">
            {data.domains.map((d) => (
              <div key={d.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium">{d.domain}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium ${
                    d.verified
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  {d.verified ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                  {d.verified ? t("dnsVerified") : t("needsDnsSetup")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--env-card-border)] text-xs font-semibold">
          {t("recentQueueTitle", { count: data.recentQueue.length })}
        </div>
        {data.recentQueue.length === 0 ? (
          <div className="p-5 text-xs text-[var(--env-muted)]">
            {t("noQueuedDeliveries")}
          </div>
        ) : (
          <div className="divide-y divide-[var(--env-border-subtle)]">
            {data.recentQueue.map((q) => (
              <div key={q.id} className="px-5 py-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium truncate">
                    {q.from_email} → {q.recipient}
                  </span>
                  <span className="rounded-full bg-[var(--env-row-hover)] px-2 py-0.5 text-[12px]">
                    {q.status} ({q.attempts}/{q.max_attempts})
                  </span>
                </div>
                <div className="text-[var(--env-muted)] truncate">{q.subject}</div>
                {q.last_error && (
                  <div className="text-[12px] text-red-600 dark:text-red-400 font-mono truncate">
                    {q.last_smtp_code ? `[${q.last_smtp_code}] ` : ""}
                    {q.last_error}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
