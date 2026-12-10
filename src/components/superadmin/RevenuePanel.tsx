"use client";

import { useEffect, useState } from "react";
import { Empty, Section, cardCls, fmtDate } from "./ui";

interface Revenue {
  mrrUsd: number;
  payingOrgs: number;
  personalSubscribers: number;
  byPlan: Array<{ planId: string; name: string; orgs: number; mrrUsd: number }>;
  trialsEndingSoon: Array<{ orgId: string; name: string; planId: string; trialEndsAt: string }>;
  cancellations30d: Array<{ orgId: string; name: string; at: string }>;
  signups: Array<{ day: string; business: number; free: number }>;
}

const usd = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

function SignupChart({ data }: { data: Revenue["signups"] }) {
  const W = 640;
  const H = 160;
  const pad = 24;
  const max = Math.max(1, ...data.map((d) => Math.max(d.business, d.free)));
  const x = (i: number) => pad + (i * (W - pad * 2)) / Math.max(1, data.length - 1);
  const y = (v: number) => H - pad - (v * (H - pad * 2)) / max;
  const line = (key: "business" | "free") =>
    data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40" role="img" aria-label="Sign-ups per day for the last 30 days">
        <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} className="stroke-[var(--env-card-border)]" />
        <line x1={pad} x2={W - pad} y1={pad} y2={pad} className="stroke-[var(--env-card-border)]" strokeDasharray="3 4" />
        <text x={pad} y={pad - 6} className="fill-[var(--env-muted)] text-[10px]">
          {max}
        </text>
        <path d={line("free")} fill="none" strokeWidth={1.75} className="stroke-[#9CA3AF]" />
        <path d={line("business")} fill="none" strokeWidth={2} className="stroke-[#1F2937] dark:stroke-[#E5E7EB]" />
        <text x={pad} y={H - 6} className="fill-[var(--env-muted)] text-[10px]">
          {data[0]?.day.slice(5)}
        </text>
        <text x={W - pad} y={H - 6} textAnchor="end" className="fill-[var(--env-muted)] text-[10px]">
          {data[data.length - 1]?.day.slice(5)}
        </text>
      </svg>
      <div className="mt-1 flex gap-4 text-[12.5px] text-[var(--env-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-[#1F2937] dark:bg-[#E5E7EB]" />
          Business organisations
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-[#9CA3AF]" />
          Free accounts
        </span>
      </div>
    </div>
  );
}

function NameDateList({ rows }: { rows: Array<{ id: string; name: string; at: string }> }) {
  if (rows.length === 0) return <Empty>None.</Empty>;
  return (
    <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
      {rows.map((r) => (
        <li key={r.id} className="py-2 flex justify-between gap-2">
          <span className="font-medium truncate">{r.name}</span>
          <span className="text-[var(--env-muted)] shrink-0">{fmtDate(r.at)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Superadmin > Revenue. */
export function RevenuePanel() {
  const [data, setData] = useState<Revenue | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/revenue")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => {
        if (active) setData(d);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (failed) return <Empty>Couldn&apos;t load revenue.</Empty>;
  if (!data) return <div className={`${cardCls} h-40 animate-pulse`} />;

  const totalBiz = data.signups.reduce((s, d) => s + d.business, 0);
  const totalFree = data.signups.reduce((s, d) => s + d.free, 0);

  return (
    <div className="space-y-4">
      <div className={`${cardCls} px-4 py-3 flex flex-wrap gap-x-6 gap-y-1 text-[13.5px] tabular-nums text-[var(--env-muted)]`}>
        <span>
          <span className="font-semibold text-[var(--env-text)]">{usd(data.mrrUsd)}</span> per month
        </span>
        <span>
          <span className="font-semibold text-[var(--env-text)]">{data.payingOrgs}</span> paying{" "}
          {data.payingOrgs === 1 ? "organisation" : "organisations"}
        </span>
        <span>
          <span className="font-semibold text-[var(--env-text)]">{data.personalSubscribers}</span> Personal{" "}
          {data.personalSubscribers === 1 ? "subscriber" : "subscribers"}
        </span>
      </div>
      <p className="text-[12.5px] text-[var(--env-muted)]">
        Worked out from the billing events we received. Yearly and pay-once plans count as one twelfth per month. Creem
        stays the record for payouts.
      </p>

      <Section title="By plan">
        {data.byPlan.length === 0 ? (
          <Empty>No paying customers yet.</Empty>
        ) : (
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="text-left text-[var(--env-muted)]">
                <th className="font-medium py-1.5">Plan</th>
                <th className="font-medium py-1.5 text-right">Customers</th>
                <th className="font-medium py-1.5 text-right">Per month</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--env-card-border)]">
              {data.byPlan.map((p) => (
                <tr key={p.planId}>
                  <td className="py-2 font-medium">{p.name}</td>
                  <td className="py-2 text-right">{p.orgs}</td>
                  <td className="py-2 text-right">{usd(p.mrrUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section
        title="Sign-ups, last 30 days"
        subtitle={`${totalBiz} business ${totalBiz === 1 ? "organisation" : "organisations"}, ${totalFree} free ${totalFree === 1 ? "account" : "accounts"}`}
      >
        <SignupChart data={data.signups} />
      </Section>

      <div className="grid md:grid-cols-2 gap-4">
        <Section title="Trials ending in 7 days">
          <NameDateList rows={data.trialsEndingSoon.map((t) => ({ id: t.orgId, name: t.name, at: t.trialEndsAt }))} />
        </Section>
        <Section title="Cancellations, last 30 days">
          <NameDateList rows={data.cancellations30d.map((c) => ({ id: c.orgId, name: c.name, at: c.at }))} />
        </Section>
      </div>
    </div>
  );
}
