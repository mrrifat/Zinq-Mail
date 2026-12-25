"use client";

import { useTranslations } from "next-intl";
import React, { useState } from "react";
import { Download } from "lucide-react";
import { formatEventTime } from "./settings/SecurityExtras";

export interface AuditRow {
  id: string;
  actor_email: string;
  action: string;
  target: string;
  ip: string;
  created_at: string;
}

/** The whole audit log on Scale: page back through all of it, or download it. */
export function AuditLogCard({ first, total, onNotify }: { first: AuditRow[]; total: number; onNotify: (msg: string) => void }) {
  const t = useTranslations("admin");
  const [rows, setRows] = useState(first);
  const [done, setDone] = useState(first.length >= total);
  const [loading, setLoading] = useState(false);

  async function showOlder() {
    setLoading(true);
    try {
      const res = await fetch(`/api/ee/audit?offset=${rows.length}`);
      const data = (await res.json().catch(() => ({}))) as { logs?: AuditRow[] };
      if (!res.ok || !data.logs) {
        onNotify("Could not load older entries. Try again.");
        return;
      }
      // New entries push older ones down, so the same row can come twice.
      const seen = new Set(rows.map((r) => r.id));
      setRows([...rows, ...data.logs.filter((r) => !seen.has(r.id))]);
      setDone(data.logs.length === 0);
    } catch {
      onNotify("Could not load older entries. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] overflow-hidden">
      <div className="px-5 py-3 border-b border-[var(--env-card-border)] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">{t("auditLog")}</h3>
          <p className="text-[12px] text-[var(--env-muted)]">
            {total.toLocaleString()} {total === 1 ? t("entry") : t("entries")}. Entries are kept for 90 days, or until you lift a legal hold.
          </p>
        </div>
        <a
          href="/api/ee/audit?format=csv"
          download
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold"
        >
          <Download className="h-3.5 w-3.5" />{t("downloadAllCsv")}</a>
      </div>
      <div className="divide-y divide-[var(--env-card-border)] max-h-96 overflow-y-auto text-xs">
        {rows.map((log) => (
          <div key={log.id} className="px-5 py-2.5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="font-mono font-semibold">{log.action}</span>
              <span className="text-[var(--env-muted)] ml-2">
                {log.actor_email || t("system")} → {log.target || "-"}
              </span>
            </div>
            <span className="text-[12px] text-[var(--env-muted)] shrink-0">{formatEventTime(log.created_at)}</span>
          </div>
        ))}
        {rows.length === 0 && <div className="p-6 text-center text-[var(--env-muted)]">{t("noAuditEventsRecordedYet")}</div>}
        {!done && (
          <div className="p-3 text-center">
            <button
              type="button"
              onClick={() => void showOlder()}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] font-semibold cursor-pointer disabled:opacity-50"
            >
              {loading ? t("loading") : t("showOlder")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
