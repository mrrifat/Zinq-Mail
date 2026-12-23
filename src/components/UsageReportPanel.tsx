"use client";

import { useEffect, useState } from "react";
import { NEARLY_FULL_PCT, USAGE_PERIODS, usageToCsv, type UsageReport, type UsageRow } from "@/lib/admin/usage-report";
import { ActionButton, Notice, SegmentedControl, StatusPill } from "./settings/SettingsUi";

type SortKey = "sent" | "received" | "usedBytes" | "usedPct";

function size(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** Admin > Usage: who sends, who receives and who is running out of space. */
export function UsageReportPanel({ onSeePlans }: { onSeePlans?: () => void }) {
  const [days, setDays] = useState<number>(30);
  const [sort, setSort] = useState<SortKey>("sent");
  const [report, setReport] = useState<UsageReport | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "plan" | "error">("loading");

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/usage?days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!active) return;
        if (!r.ok || !d) return setState("error");
        if (!d.allowed) return setState("plan");
        setReport(d.report);
        setState("ready");
      })
      .catch(() => active && setState("error"));
    return () => {
      active = false;
    };
  }, [days]);

  if (state === "plan") {
    return (
      <Notice tone="info">
        Usage reports come with the Business plan and larger.
        {onSeePlans && (
          <button type="button" onClick={onSeePlans} className="ml-1 font-medium underline cursor-pointer">See plans</button>
        )}
      </Notice>
    );
  }
  if (state === "error") return <Notice tone="err">Could not load the report. Please try again.</Notice>;
  if (!report) return <p className="text-[13px] text-[var(--env-muted)]">Loading...</p>;

  const rows = [...report.rows].sort((a, b) => b[sort] - a[sort] || a.email.localeCompare(b.email));
  const nearlyFull = report.rows.filter((r) => r.usedPct >= NEARLY_FULL_PCT).sort((a, b) => b.usedPct - a.usedPct);

  function download() {
    const url = URL.createObjectURL(new Blob([usageToCsv(report!)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `usage-${report!.days}-days-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const heading = (key: SortKey, label: string) => (
    <th className="px-3 py-3 text-right font-semibold" aria-sort={sort === key ? "descending" : "none"}>
      <button type="button" onClick={() => setSort(key)} className={`cursor-pointer hover:underline ${sort === key ? "text-[var(--env-text)]" : ""}`}>{label}</button>
    </th>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Period"
          value={days}
          onChange={setDays}
          options={USAGE_PERIODS.map((d) => ({ value: d as number, label: `${d} days` }))}
        />
        <ActionButton variant="secondary" onClick={download}>Export CSV</ActionButton>
      </div>
      <p className="text-[13px]">
        In the last {report.days} days your team sent <strong className="font-semibold tabular-nums">{report.totals.sent.toLocaleString()}</strong> and received{" "}
        <strong className="font-semibold tabular-nums">{report.totals.received.toLocaleString()}</strong> emails. Mailboxes use {size(report.totals.usedBytes)} in total.
      </p>
      {nearlyFull.length > 0 && (
        <Notice tone="warn">
          Running out of space: {nearlyFull.slice(0, 5).map((r) => `${r.email} (${r.usedPct}%)`).join(", ")}
          {nearlyFull.length > 5 ? ` and ${nearlyFull.length - 5} more` : ""}. You can raise a mailbox&apos;s limit in Mailboxes.
        </Notice>
      )}
      <div className="overflow-x-auto rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)]">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[var(--env-card-border)] text-[12px] text-[var(--env-muted)]">
            <tr>
              <th className="px-4 py-3 font-semibold">Mailbox</th>
              {heading("sent", "Sent")}
              {heading("received", "Received")}
              {heading("usedBytes", "Storage")}
              {heading("usedPct", "Full")}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--env-border-subtle)]">
            {rows.map((r) => <Row key={r.id} row={r} />)}
          </tbody>
        </table>
      </div>
      <p className="text-[12.5px] text-[var(--env-muted)]">
        Counted from mail still in each mailbox, without spam, drafts and shared inboxes. Admins see numbers only, never who people write to or what about.
      </p>
    </div>
  );
}

function Row({ row }: { row: UsageRow }) {
  return (
    <tr className="hover:bg-[var(--env-row-hover)]">
      <td className="px-4 py-3">
        <div className="font-medium">{row.name}</div>
        <div className="text-[12px] text-[var(--env-muted)]">{row.email}{row.status === "suspended" ? " (suspended)" : ""}</div>
      </td>
      <td className="px-3 py-3 text-right tabular-nums">{row.sent.toLocaleString()}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.received.toLocaleString()}</td>
      <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">{size(row.usedBytes)}{row.quotaBytes ? ` of ${size(row.quotaBytes)}` : ""}</td>
      <td className="px-3 py-3 text-right tabular-nums">
        {!row.quotaBytes ? "" : row.usedPct >= NEARLY_FULL_PCT ? <StatusPill tone={row.usedPct >= 95 ? "err" : "warn"}>{row.usedPct}%</StatusPill> : `${row.usedPct}%`}
      </td>
    </tr>
  );
}
