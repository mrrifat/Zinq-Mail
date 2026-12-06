"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Shield,
  AlertTriangle,
  Server,
  Activity,
  Cpu,
  Plus,
  RefreshCw,
  Users,
  Trash2,
} from "lucide-react";

interface SuperOrgRow {
  id: string;
  name: string;
  slug: string;
  plan_id: string;
  billing_status: string;
  status: string;
  mailbox_count: number;
  max_mailboxes: number;
  storage_used_bytes: number;
  pooled_quota_bytes: number;
  domain_count: number;
  sends_today: number;
}

interface AbuseCaseItem {
  id: string;
  email: string;
  reason: string;
  severity: string;
  status: string;
  evidence_json: string;
  created_at: string;
}

interface BillingAlertItem {
  id: string;
  org_id: string;
  alert_type: string;
  threshold_pct: number;
  message: string;
  acknowledged: number;
  created_at: string;
}

interface SendingIpItem {
  id: string;
  ip_address: string;
  pool: "free" | "paid";
  status: "warming" | "active" | "paused";
  warmup_stage: number;
  daily_limit: number;
  sent_today: number;
  ptr_hostname: string;
}

interface WorkerJobItem {
  id: string;
  queue: string;
  job_type: string;
  status: string;
  attempts: number;
  max_attempts: number;
  last_error: string;
  created_at: string;
}

interface StaffItem {
  id: string;
  email: string;
  staff_role: "trust_safety" | "billing_ops" | "ops_monitor" | "support";
  added_by: string;
  created_at: string;
}

interface ErrorEventItem {
  id: string;
  source: string;
  level: string;
  message: string;
  sentry_event_id: string;
  created_at: string;
}

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function SuperAdminPage() {
  const [tab, setTab] = useState<"orgs" | "abuse" | "ips" | "ops" | "staff">("orgs");
  const [me, setMe] = useState<{
    email: string;
    staffRole: string;
    permissions: string[];
  } | null>(null);
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [cases, setCases] = useState<AbuseCaseItem[]>([]);
  const [alerts, setAlerts] = useState<BillingAlertItem[]>([]);
  const [ips, setIps] = useState<SendingIpItem[]>([]);
  const [jobCounts, setJobCounts] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<WorkerJobItem[]>([]);
  const [errors, setErrors] = useState<ErrorEventItem[]>([]);
  const [staff, setStaff] = useState<StaffItem[]>([]);

  const [newIp, setNewIp] = useState("");
  const [newPool, setNewPool] = useState<"free" | "paid">("paid");
  const [newWarmup, setNewWarmup] = useState(true);

  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState<
    "trust_safety" | "billing_ops" | "ops_monitor" | "support"
  >("support");

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    const [staffRes, orgsRes] = await Promise.all([
      fetch("/api/superadmin/staff"),
      fetch("/api/superadmin/orgs"),
    ]);

    if (!staffRes.ok) {
      const data = await staffRes.json().catch(() => ({}));
      if (staffRes.status === 401) {
        setError("You are not signed in. Please sign in as the owner (alex@zinq.local) or a staff member first.");
      } else {
        setError(data.error || "Platform owner or staff access required.");
      }
      setLoading(false);
      return;
    }

    const staffData = await staffRes.json();
    setMe(staffData.me || null);
    setStaff(staffData.staff || []);

    if (orgsRes.ok) {
      const data = await orgsRes.json();
      setOrgs(data.orgs || []);
    }

    const [abuseRes, ipsRes, jobsRes, errRes] = await Promise.all([
      fetch("/api/superadmin/abuse"),
      fetch("/api/superadmin/ips"),
      fetch("/api/admin/jobs"),
      fetch("/api/monitoring/errors"),
    ]);

    if (abuseRes.ok) {
      const ad = await abuseRes.json();
      setCases(ad.cases || []);
      setAlerts(ad.billingAlerts || []);
    }
    if (ipsRes.ok) {
      const idata = await ipsRes.json();
      setIps(idata.ips || []);
    }
    if (jobsRes.ok) {
      const jdata = await jobsRes.json();
      setJobCounts(jdata.counts || {});
      setJobs(jdata.recentJobs || []);
    }
    if (errRes.ok) {
      const edata = await errRes.json();
      setErrors(edata.errors || []);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const can = (perm: string) => Boolean(me?.permissions.includes(perm));

  async function updateOrg(orgId: string, patch: Record<string, string>) {
    await fetch("/api/superadmin/orgs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, ...patch }),
    });
    await load();
  }

  async function handleAbuseAction(
    caseId: string,
    action: "investigating" | "resolve" | "suspend" | "unsuspend"
  ) {
    await fetch("/api/superadmin/abuse", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caseId, action }),
    });
    await load();
  }

  async function handleAddIp(e: React.FormEvent) {
    e.preventDefault();
    if (!newIp.trim()) return;
    const res = await fetch("/api/superadmin/ips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ipAddress: newIp.trim(),
        pool: newPool,
        startWarmup: newWarmup,
      }),
    });
    if (res.ok) {
      setNewIp("");
      await load();
    }
  }

  async function handleIpStatus(id: string, status: "warming" | "active" | "paused") {
    await fetch("/api/superadmin/ips", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    await load();
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffEmail.trim()) return;
    const res = await fetch("/api/superadmin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: staffEmail.trim(), staffRole }),
    });
    if (res.ok) {
      setStaffEmail("");
      await load();
    }
  }

  async function handleRemoveStaff(id: string) {
    await fetch(`/api/superadmin/staff?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  const totalSendsToday = orgs.reduce((s, o) => s + (o.sends_today || 0), 0);
  const openAbuseCount = cases.filter((c) => c.status === "open").length;
  const activeAlertsCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B] p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="h-9 w-9 rounded-xl btn-zinq-primary grid place-items-center">
              <Shield className="h-4 w-4" />
            </span>
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-xl font-semibold">
                Zinq Platform Operations
              </h1>
              <p className="text-xs text-[#5A6370]">
                {me
                  ? `Signed in as ${me.email} · Role: ${me.staffRole}`
                  : "Organisations, billing, abuse, IP pools, and staff monitoring"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/status"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E3E6DE] bg-white text-xs font-semibold"
            >
              <Activity className="h-3.5 w-3.5" />
              Status Page
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E3E6DE] bg-white text-xs font-semibold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Mail
            </Link>
          </div>
        </div>

        {!loading && !error && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-white border border-[#E3E6DE] p-4">
                <div className="text-xs text-[#5A6370]">Organisations</div>
                <div className="text-2xl font-bold mt-1">{orgs.length}</div>
              </div>
              <div className="rounded-2xl bg-white border border-[#E3E6DE] p-4">
                <div className="text-xs text-[#5A6370]">Sends Today</div>
                <div className="text-2xl font-bold mt-1">{totalSendsToday}</div>
              </div>
              <div className="rounded-2xl bg-white border border-[#E3E6DE] p-4">
                <div className="text-xs text-[#5A6370]">Open Abuse Cases</div>
                <div className="text-2xl font-bold mt-1 text-red-600">{openAbuseCount}</div>
              </div>
              <div className="rounded-2xl bg-white border border-[#E3E6DE] p-4">
                <div className="text-xs text-[#5A6370]">Active Billing Alerts</div>
                <div className="text-2xl font-bold mt-1 text-amber-600">{activeAlertsCount}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-b border-[#E3E6DE] pb-3">
              {(
                [
                  ["orgs", `Organisations (${orgs.length})`, Shield, true],
                  ["abuse", `Abuse & Billing (${openAbuseCount})`, AlertTriangle, can("abuse:read") || can("billing:read")],
                  ["ips", `Sending IPs (${ips.length})`, Server, can("ips:read")],
                  ["ops", `Queue & Errors (${errors.length})`, Cpu, can("ops:read")],
                  ["staff", `Staff (${staff.length})`, Users, can("staff:manage")],
                ] as const
              )
                .filter(([, , , allowed]) => allowed)
                .map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                      tab === key
                        ? "bg-[#11151B] text-white"
                        : "bg-white border border-[#E3E6DE] text-[#5A6370] hover:text-[#11151B]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
            </div>
          </>
        )}

        {loading ? (
          <div className="p-8 text-center text-sm text-[#5A6370]">Loading...</div>
        ) : error ? (
          <div className="p-6 rounded-2xl bg-white border border-[#E3E6DE] text-sm text-red-600 space-y-3">
            <div className="font-semibold">{error}</div>
            <p className="text-xs text-[#5A6370]">
              Sign in as the primary organisation owner (<code>alex@zinq.local</code>), or ask the owner to add your email under{" "}
              <strong>Platform Operations → Staff</strong>.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl btn-zinq-primary text-xs font-semibold"
            >
              Go to Sign In
            </Link>
          </div>
        ) : tab === "orgs" ? (
          <div className="rounded-2xl bg-white border border-[#E3E6DE] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F8F4] border-b border-[#E3E6DE] text-[#5A6370]">
                <tr>
                  <th className="px-4 py-3">Organisation</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Billing</th>
                  <th className="px-4 py-3">Mailboxes</th>
                  <th className="px-4 py-3">Pooled Storage</th>
                  <th className="px-4 py-3">Sends Today</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2EC]">
                {orgs.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{o.name}</div>
                      <div className="font-mono text-[11px] text-[#5A6370]">
                        {o.slug} · {o.domain_count} domain(s)
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        disabled={!can("orgs:write")}
                        value={o.plan_id}
                        onChange={(e) => void updateOrg(o.id, { planId: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-[#E3E6DE] bg-[#F7F8F4] text-xs disabled:opacity-60"
                      >
                        <option value="free">Free</option>
                        <option value="solo">Solo ($4)</option>
                        <option value="team">Team ($19)</option>
                        <option value="business">Business ($49)</option>
                        <option value="scale">Scale ($149)</option>
                        <option value="enterprise">Enterprise ($499+)</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full bg-[#F7F8F4] font-medium">
                        {o.billing_status || "active"}
                      </span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {o.mailbox_count} / {o.max_mailboxes}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatGb(o.storage_used_bytes)} / {formatGb(o.pooled_quota_bytes)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{o.sends_today}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={!can("orgs:write")}
                        onClick={() =>
                          void updateOrg(o.id, {
                            status: o.status === "suspended" ? "active" : "suspended",
                          })
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold disabled:opacity-60 ${
                          o.status === "suspended"
                            ? "bg-red-100 text-red-700"
                            : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {o.status}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tab === "abuse" ? (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-[#E3E6DE] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E3E6DE] flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#5A6370]">
                  Abuse Cases
                </h2>
                {can("abuse:write") && (
                  <button
                    type="button"
                    onClick={() =>
                      void fetch("/api/superadmin/abuse", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "scan" }),
                      }).then(() => load())
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#11151B] text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Scan Signals
                  </button>
                )}
              </div>
              <div className="divide-y divide-[#F0F2EC]">
                {cases.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5A6370]">
                    No abuse cases detected.
                  </div>
                ) : (
                  cases.map((c) => (
                    <div
                      key={c.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold">
                          {c.email || "System"} — {c.reason}
                        </div>
                        <div className="text-[11px] text-[#5A6370] mt-0.5">
                          Severity: <span className="font-semibold">{c.severity}</span> · Status:{" "}
                          <span className="font-semibold">{c.status}</span> ·{" "}
                          {new Date(c.created_at).toLocaleString()}
                        </div>
                      </div>
                      {can("abuse:write") && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleAbuseAction(c.id, "suspend")}
                            className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                          >
                            Suspend User
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAbuseAction(c.id, "resolve")}
                            className="px-2.5 py-1 rounded-lg border border-[#E3E6DE] text-[11px]"
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-[#E3E6DE] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E3E6DE] text-xs font-semibold uppercase tracking-wider text-[#5A6370]">
                Usage-Based Billing Alerts
              </div>
              <div className="divide-y divide-[#F0F2EC]">
                {alerts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5A6370]">
                    All organisations are within quota thresholds.
                  </div>
                ) : (
                  alerts.map((a) => (
                    <div key={a.id} className="px-4 py-3 text-xs flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold">{a.message}</div>
                        <div className="text-[11px] text-[#5A6370]">
                          {a.alert_type} · Threshold {a.threshold_pct}%
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                        {a.acknowledged ? "Acknowledged" : "Active"}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : tab === "ips" ? (
          <div className="space-y-4">
            {can("ips:write") && (
              <form
                onSubmit={handleAddIp}
                className="rounded-2xl bg-white border border-[#E3E6DE] p-4 flex flex-wrap items-center gap-3 text-xs"
              >
                <input
                  type="text"
                  placeholder="IPv4 address (e.g. 198.51.100.10)"
                  value={newIp}
                  onChange={(e) => setNewIp(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[#E3E6DE] font-mono w-56"
                />
                <select
                  value={newPool}
                  onChange={(e) => setNewPool(e.target.value as "free" | "paid")}
                  className="px-3 py-1.5 rounded-lg border border-[#E3E6DE]"
                >
                  <option value="paid">Paid Pool</option>
                  <option value="free">Free Pool</option>
                </select>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newWarmup}
                    onChange={(e) => setNewWarmup(e.target.checked)}
                  />
                  Start 28-day warm-up
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#11151B] text-white font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Sending IP
                </button>
              </form>
            )}

            <div className="rounded-2xl bg-white border border-[#E3E6DE] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F7F8F4] border-b border-[#E3E6DE] text-[#5A6370]">
                  <tr>
                    <th className="px-4 py-3">IP Address</th>
                    <th className="px-4 py-3">Pool</th>
                    <th className="px-4 py-3">Warm-up Stage</th>
                    <th className="px-4 py-3">Sent Today / Limit</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2EC]">
                  {ips.map((ip) => (
                    <tr key={ip.id}>
                      <td className="px-4 py-3 font-mono font-semibold">{ip.ip_address}</td>
                      <td className="px-4 py-3 uppercase font-semibold">{ip.pool}</td>
                      <td className="px-4 py-3">Stage {ip.warmup_stage} / 6</td>
                      <td className="px-4 py-3 tabular-nums">
                        {ip.sent_today} / {ip.daily_limit}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          disabled={!can("ips:write")}
                          value={ip.status}
                          onChange={(e) =>
                            void handleIpStatus(
                              ip.id,
                              e.target.value as "warming" | "active" | "paused"
                            )
                          }
                          className="px-2 py-1 rounded-lg border border-[#E3E6DE] bg-[#F7F8F4] disabled:opacity-60"
                        >
                          <option value="warming">Warming</option>
                          <option value="active">Active</option>
                          <option value="paused">Paused</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === "staff" ? (
          <div className="space-y-4">
            <form
              onSubmit={handleAddStaff}
              className="rounded-2xl bg-white border border-[#E3E6DE] p-4 flex flex-wrap items-center gap-3 text-xs"
            >
              <input
                type="email"
                required
                placeholder="Staff email (e.g. ops@zinq.local)"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[#E3E6DE] w-64"
              />
              <select
                value={staffRole}
                onChange={(e) =>
                  setStaffRole(
                    e.target.value as
                      | "trust_safety"
                      | "billing_ops"
                      | "ops_monitor"
                      | "support"
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-[#E3E6DE]"
              >
                <option value="support">Support (Read-only)</option>
                <option value="trust_safety">Trust &amp; Safety (Abuse + Suspend)</option>
                <option value="billing_ops">Billing Ops (Plans + Alerts)</option>
                <option value="ops_monitor">Ops Monitor (IPs + Queue + Errors)</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#11151B] text-white font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Grant Staff Access
              </button>
            </form>

            <div className="rounded-2xl bg-white border border-[#E3E6DE] divide-y divide-[#F0F2EC]">
              {staff.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5A6370]">
                  No staff members added yet. Add a teammate above to grant them monitoring access.
                </div>
              ) : (
                staff.map((s) => (
                  <div key={s.id} className="px-4 py-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold">{s.email}</div>
                      <div className="text-[11px] text-[#5A6370]">
                        Role: <span className="font-mono font-semibold">{s.staff_role}</span> · Added by {s.added_by}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveStaff(s.id)}
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                      title="Revoke access"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-[#E3E6DE] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex gap-4 text-xs">
                  <span>Pending: <strong>{jobCounts.pending || 0}</strong></span>
                  <span>Processing: <strong>{jobCounts.processing || 0}</strong></span>
                  <span>Completed: <strong>{jobCounts.completed || 0}</strong></span>
                  <span className="text-red-600">Dead: <strong>{jobCounts.dead || 0}</strong></span>
                </div>
                {can("ops:write") && (
                  <button
                    type="button"
                    onClick={() =>
                      void fetch("/api/admin/jobs", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "process" }),
                      }).then(() => load())
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#11151B] text-white text-xs font-semibold"
                  >
                    Process Queue Now
                  </button>
                )}
              </div>
              <div className="divide-y divide-[#F0F2EC] text-xs">
                {jobs.map((j) => (
                  <div key={j.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-mono font-semibold">{j.job_type}</span>{" "}
                      <span className="text-[#5A6370]">({j.queue})</span>
                      {j.last_error && (
                        <div className="text-[11px] text-red-600">{j.last_error}</div>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#F7F8F4] font-semibold">
                      {j.status} ({j.attempts}/{j.max_attempts})
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-[#E3E6DE] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E3E6DE] text-xs font-semibold uppercase tracking-wider text-[#5A6370]">
                Recent Error Events (Sentry)
              </div>
              <div className="divide-y divide-[#F0F2EC] text-xs">
                {errors.length === 0 ? (
                  <div className="p-6 text-center text-[#5A6370]">No errors recorded.</div>
                ) : (
                  errors.map((err) => (
                    <div key={err.id} className="px-4 py-3">
                      <div className="font-semibold text-red-700">
                        [{err.source}] {err.message}
                      </div>
                      <div className="text-[11px] text-[#5A6370] font-mono mt-0.5">
                        Sentry ID: {err.sentry_event_id} · {new Date(err.created_at).toLocaleString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
