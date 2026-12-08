"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ZinqSelect } from "@/components/ZinqSelect";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Cpu,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";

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

type SuperTab = "orgs" | "abuse" | "ips" | "ops" | "staff";

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function SuperAdminPage() {
  const [tab, setTab] = useState<SuperTab>("orgs");
  const [me, setMe] = useState<{
    email: string;
    staffRole: string;
    permissions: string[];
  } | null>(null);
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [orgQuery, setOrgQuery] = useState("");
  const [orgFilter, setOrgFilter] = useState<"all" | "active" | "suspended" | "free" | "paid">("all");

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
  const [errorStatus, setErrorStatus] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError("");
    setErrorStatus(0);
    setRefreshing(true);
    try {
      const [staffRes, orgsRes] = await Promise.all([
        fetch("/api/superadmin/staff"),
        fetch("/api/superadmin/orgs"),
      ]);

      if (!staffRes.ok) {
        const data = await staffRes.json().catch(() => ({}));
        setErrorStatus(staffRes.status);
        if (staffRes.status === 401) {
          setError("You are not signed in. Please sign in as the platform owner or a staff member first.");
        } else {
          setError(data.error || "Platform owner or staff access required.");
        }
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
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    applyZinqTheme(resolveActiveTheme());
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

  const filteredOrgs = useMemo(() => {
    const q = orgQuery.trim().toLowerCase();
    return orgs.filter((o) => {
      if (orgFilter === "active" && o.status === "suspended") return false;
      if (orgFilter === "suspended" && o.status !== "suspended") return false;
      if (orgFilter === "free" && o.plan_id !== "free") return false;
      if (orgFilter === "paid" && o.plan_id === "free") return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.slug.toLowerCase().includes(q) ||
        o.plan_id.toLowerCase().includes(q)
      );
    });
  }, [orgs, orgQuery, orgFilter]);

  const totalSendsToday = orgs.reduce((s, o) => s + (o.sends_today || 0), 0);
  const totalMailboxes = orgs.reduce((s, o) => s + (o.mailbox_count || 0), 0);
  const openAbuseCount = cases.filter((c) => c.status === "open").length;
  const activeAlertsCount = alerts.filter((a) => !a.acknowledged).length;

  const navItems: Array<{
    key: SuperTab;
    label: string;
    Icon: React.ElementType;
    badge?: string;
    allowed: boolean;
  }> = [
    { key: "orgs", label: "Organisations", Icon: Building2, badge: String(orgs.length), allowed: true },
    {
      key: "abuse",
      label: "Abuse & Billing",
      Icon: AlertTriangle,
      badge: openAbuseCount > 0 ? String(openAbuseCount) : undefined,
      allowed: can("abuse:read") || can("billing:read"),
    },
    { key: "ips", label: "Sending IPs", Icon: Server, badge: String(ips.length), allowed: can("ips:read") },
    {
      key: "ops",
      label: "Queue & Errors",
      Icon: Cpu,
      badge: errors.length > 0 ? String(errors.length) : undefined,
      allowed: can("ops:read"),
    },
    { key: "staff", label: "Platform Staff", Icon: Users, badge: String(staff.length), allowed: can("staff:manage") },
  ];

  const cardCls =
    "rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] shadow-2xs";
  const inputCls =
    "h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] text-xs placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70";

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex text-[#11151B] dark:text-[#EEF1EA]"
    >
      {/* Left Sidebar (Desktop) */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-[#11151B] text-[#EEF1EA] sticky top-0 h-screen border-r border-[#262E38]">
        <div className="px-5 pt-5 pb-4 flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/zinq-logo-dark.svg" alt="Zinq Mail" className="h-6 w-auto" />
          <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-[#E8693A]/20 text-[#E8693A]">
            Superadmin
          </span>
        </div>

        <nav className="flex-1 px-3 space-y-1">
          {navItems
            .filter((n) => n.allowed)
            .map(({ key, label, Icon, badge }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`relative w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-[13px] transition cursor-pointer ${
                    active
                      ? "bg-[#1B222B] text-[#EEF1EA] font-semibold"
                      : "text-[#9AA3AE] hover:bg-white/[0.04] hover:text-[#EEF1EA]"
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#E8693A]" />
                  )}
                  <Icon className={`h-4 w-4 ${active ? "text-[#E8693A]" : ""}`} />
                  <span className="flex-1 text-left truncate">{label}</span>
                  {badge && (
                    <span className="text-[11px] tabular-nums text-[#9AA3AE]">{badge}</span>
                  )}
                </button>
              );
            })}
        </nav>

        <div className="p-3 border-t border-[#262E38] space-y-1 text-[12.5px]">
          <Link
            href="/admin"
            className="h-9 px-3 rounded-xl flex items-center gap-2.5 text-[#9AA3AE] hover:text-[#EEF1EA] hover:bg-white/[0.04]"
          >
            <ShieldCheck className="h-4 w-4 text-[#E8693A]" />
            <span className="flex-1">Org Admin</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            href="/status"
            className="h-9 px-3 rounded-xl flex items-center gap-2.5 text-[#9AA3AE] hover:text-[#EEF1EA] hover:bg-white/[0.04]"
          >
            <Activity className="h-4 w-4" />
            <span className="flex-1">Status Page</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            href="/"
            className="h-9 px-3 rounded-xl flex items-center gap-2.5 text-[#9AA3AE] hover:text-[#EEF1EA] hover:bg-white/[0.04]"
          >
            <Mail className="h-4 w-4" />
            <span className="flex-1">Open Webmail</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={{
            backgroundColor: "var(--env-card-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="h-[52px] border-b sticky top-0 z-20 px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-7 w-7 rounded-lg btn-zinq-primary grid place-items-center shrink-0">
              <Shield className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <h1 className="font-[family-name:var(--font-display)] text-sm font-semibold truncate">
                Platform Operations
              </h1>
              {me && (
                <p className="text-[11px] text-[var(--env-muted)] truncate hidden sm:block">
                  {me.email} · {me.staffRole}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              style={{ borderColor: "var(--env-card-border)" }}
              className="h-8 px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <Link
              href="/"
              style={{ borderColor: "var(--env-card-border)" }}
              className="lg:hidden h-8 px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Mail
            </Link>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        {!loading && !error && (
          <div
            style={{ borderColor: "var(--env-card-border)" }}
            className="lg:hidden border-b px-4 py-2 flex gap-1.5 overflow-x-auto"
          >
            {navItems
              .filter((n) => n.allowed)
              .map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  style={
                    tab === key ? { backgroundColor: "var(--env-nav-active)" } : undefined
                  }
                  className={`h-8 px-3 rounded-xl text-xs whitespace-nowrap cursor-pointer ${
                    tab === key ? "font-semibold" : "text-[var(--env-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    style={{ backgroundColor: "var(--env-card-bg)" }}
                    className="h-24 rounded-2xl border border-[var(--env-card-border)]"
                  />
                ))}
              </div>
              <div
                style={{ backgroundColor: "var(--env-card-bg)" }}
                className="h-64 rounded-2xl border border-[var(--env-card-border)]"
              />
            </div>
          ) : error ? (
            <div className={`${cardCls} p-6 max-w-lg space-y-3`}>
              <div className="flex items-center gap-2 text-sm font-semibold text-red-600 dark:text-red-400">
                <Shield className="h-4 w-4 shrink-0" />
                {error}
              </div>
              <p className="text-xs text-[var(--env-muted)] leading-relaxed">
                {error.toLowerCase().includes("2fa") || error.toLowerCase().includes("passkey")
                  ? "Platform Operations requires Two-Factor Authentication (2FA) or a Passkey on your account."
                  : "Sign in as the platform owner (ZINQ_SUPERADMIN_EMAILS or org-default owner), or ask the owner to add your email under Platform Staff."}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {errorStatus === 401 ? (
                  <Link href="/" className="h-9 px-4 rounded-xl btn-zinq-primary text-xs font-semibold inline-flex items-center gap-1.5">
                    Sign in to Webmail
                  </Link>
                ) : error.toLowerCase().includes("2fa") || error.toLowerCase().includes("passkey") ? (
                  <Link
                    href="/settings?tab=security"
                    className="h-9 px-4 rounded-xl btn-zinq-primary text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Enable 2FA in Settings
                  </Link>
                ) : (
                  <Link href="/" className="h-9 px-4 rounded-xl btn-zinq-primary text-xs font-semibold inline-flex items-center gap-1.5">
                    Back to Webmail
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* KPI Summary */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className={`${cardCls} p-4`}>
                  <div className="text-xs text-[var(--env-muted)]">Organisations</div>
                  <div className="text-2xl font-bold mt-1 tabular-nums">{orgs.length}</div>
                  <div className="text-[11px] text-[var(--env-muted)] mt-0.5 tabular-nums">
                    {totalMailboxes} total mailboxes
                  </div>
                </div>
                <div className={`${cardCls} p-4`}>
                  <div className="text-xs text-[var(--env-muted)]">Sends Today</div>
                  <div className="text-2xl font-bold mt-1 tabular-nums">{totalSendsToday}</div>
                  <div className="text-[11px] text-[var(--env-muted)] mt-0.5">Outbound across all orgs</div>
                </div>
                <div className={`${cardCls} p-4`}>
                  <div className="text-xs text-[var(--env-muted)]">Open Abuse Cases</div>
                  <div className="text-2xl font-bold mt-1 tabular-nums text-red-600 dark:text-red-400">
                    {openAbuseCount}
                  </div>
                  <div className="text-[11px] text-[var(--env-muted)] mt-0.5">{cases.length} total cases</div>
                </div>
                <div className={`${cardCls} p-4`}>
                  <div className="text-xs text-[var(--env-muted)]">Active Billing Alerts</div>
                  <div className="text-2xl font-bold mt-1 tabular-nums text-amber-600 dark:text-amber-400">
                    {activeAlertsCount}
                  </div>
                  <div className="text-[11px] text-[var(--env-muted)] mt-0.5">{alerts.length} total alerts</div>
                </div>
              </div>

              {tab === "orgs" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="relative w-full sm:w-72">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--env-muted)]" />
                      <input
                        type="search"
                        value={orgQuery}
                        onChange={(e) => setOrgQuery(e.target.value)}
                        placeholder="Search org name, slug, or plan"
                        className={`${inputCls} w-full pl-8`}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {(["all", "active", "suspended", "free", "paid"] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setOrgFilter(f)}
                          style={
                            orgFilter === f
                              ? { backgroundColor: "var(--env-nav-active)" }
                              : { borderColor: "var(--env-card-border)" }
                          }
                          className={`h-8 px-3 rounded-xl border text-xs capitalize cursor-pointer transition ${
                            orgFilter === f
                              ? "font-semibold border-transparent"
                              : "text-[var(--env-muted)] hover:text-current"
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={`${cardCls} overflow-x-auto`}>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--env-card-border)] text-[var(--env-muted)]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Organisation</th>
                          <th className="px-4 py-3 font-medium">Plan</th>
                          <th className="px-4 py-3 font-medium">Billing</th>
                          <th className="px-4 py-3 font-medium">Mailboxes</th>
                          <th className="px-4 py-3 font-medium">Pooled Storage</th>
                          <th className="px-4 py-3 font-medium">Sends Today</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--env-card-border)]">
                        {filteredOrgs.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-[var(--env-muted)]">
                              No organisations match this filter.
                            </td>
                          </tr>
                        ) : (
                          filteredOrgs.map((o) => (
                            <tr key={o.id} className="hover:bg-[var(--env-row-hover)] transition">
                              <td className="px-4 py-3">
                                <div className="font-semibold">{o.name}</div>
                                <div className="font-mono text-[11px] text-[var(--env-muted)]">
                                  {o.slug} · {o.domain_count} domain(s)
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <ZinqSelect
                                  aria-label={`Plan for ${o.name}`}
                                  size="xs"
                                  disabled={!can("orgs:write")}
                                  className="w-36"
                                  value={o.plan_id}
                                  onChange={(v) => void updateOrg(o.id, { planId: v })}
                                  options={[
                                    { value: "free", label: "Free" },
                                    { value: "solo", label: "Solo ($4)" },
                                    { value: "team", label: "Team ($19)" },
                                    { value: "business", label: "Business ($49)" },
                                    { value: "scale", label: "Scale ($149)" },
                                    { value: "enterprise", label: "Enterprise ($499+)" },
                                  ]}
                                />
                              </td>
                              <td className="px-4 py-3">
                                <ZinqSelect
                                  aria-label={`Billing status for ${o.name}`}
                                  size="xs"
                                  disabled={!can("orgs:write")}
                                  className="w-28"
                                  value={o.billing_status || "active"}
                                  onChange={(v) =>
                                    void updateOrg(o.id, { billingStatus: v })
                                  }
                                  options={[
                                    { value: "active", label: "active" },
                                    { value: "trialing", label: "trialing" },
                                    { value: "past_due", label: "past_due" },
                                  ]}
                                />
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
                                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer disabled:opacity-60 zinq-press ${
                                    o.status === "suspended"
                                      ? "bg-red-500/15 text-red-600 dark:text-red-400"
                                      : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                  }`}
                                >
                                  {o.status}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === "abuse" && (
                <div className="space-y-6">
                  <div className={`${cardCls} overflow-hidden`}>
                    <div className="px-4 py-3 border-b border-[var(--env-card-border)] flex items-center justify-between">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--env-muted)]">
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl btn-zinq-primary text-xs font-semibold cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Scan Signals
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)]">
                      {cases.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[var(--env-muted)]">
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
                              <div className="text-[11px] text-[var(--env-muted)] mt-0.5">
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
                                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Suspend User
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleAbuseAction(c.id, "resolve")}
                                  className="px-2.5 py-1 rounded-lg border border-[var(--env-card-border)] text-[11px] hover:bg-[var(--env-row-hover)] cursor-pointer"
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

                  <div className={`${cardCls} overflow-hidden`}>
                    <div className="px-4 py-3 border-b border-[var(--env-card-border)] text-xs font-semibold uppercase tracking-wider text-[var(--env-muted)]">
                      Usage-Based Billing Alerts
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)]">
                      {alerts.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[var(--env-muted)]">
                          All organisations are within quota thresholds.
                        </div>
                      ) : (
                        alerts.map((a) => (
                          <div
                            key={a.id}
                            className="px-4 py-3 text-xs flex items-center justify-between gap-3"
                          >
                            <div>
                              <div className="font-semibold">{a.message}</div>
                              <div className="text-[11px] text-[var(--env-muted)]">
                                {a.alert_type} · Threshold {a.threshold_pct}%
                              </div>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                              {a.acknowledged ? "Acknowledged" : "Active"}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === "ips" && (
                <div className="space-y-4">
                  {can("ips:write") && (
                    <form
                      onSubmit={handleAddIp}
                      className={`${cardCls} p-4 flex flex-wrap items-center gap-3 text-xs`}
                    >
                      <input
                        type="text"
                        placeholder="IPv4 address (e.g. 198.51.100.10)"
                        value={newIp}
                        onChange={(e) => setNewIp(e.target.value)}
                        className={`${inputCls} font-mono w-56`}
                      />
                      <ZinqSelect
                        aria-label="IP Pool"
                        size="xs"
                        className="w-32"
                        value={newPool}
                        onChange={(v) => setNewPool(v as "free" | "paid")}
                        options={[
                          { value: "paid", label: "Paid Pool" },
                          { value: "free", label: "Free Pool" },
                        ]}
                      />
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newWarmup}
                          onChange={(e) => setNewWarmup(e.target.checked)}
                          className="accent-[var(--env-accent)]"
                        />
                        Start 28-day warm-up
                      </label>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl btn-zinq-primary font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Sending IP
                      </button>
                    </form>
                  )}

                  <div className={`${cardCls} overflow-x-auto`}>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--env-card-border)] text-[var(--env-muted)]">
                        <tr>
                          <th className="px-4 py-3 font-medium">IP Address</th>
                          <th className="px-4 py-3 font-medium">Pool</th>
                          <th className="px-4 py-3 font-medium">Warm-up Stage</th>
                          <th className="px-4 py-3 font-medium">Sent Today / Limit</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--env-card-border)]">
                        {ips.map((ip) => (
                          <tr key={ip.id} className="hover:bg-[var(--env-row-hover)] transition">
                            <td className="px-4 py-3 font-mono font-semibold">{ip.ip_address}</td>
                            <td className="px-4 py-3 uppercase font-semibold">{ip.pool}</td>
                            <td className="px-4 py-3">Stage {ip.warmup_stage} / 6</td>
                            <td className="px-4 py-3 tabular-nums">
                              {ip.sent_today} / {ip.daily_limit}
                            </td>
                            <td className="px-4 py-3">
                              <ZinqSelect
                                aria-label={`Status for ${ip.ip_address}`}
                                size="xs"
                                disabled={!can("ips:write")}
                                className="w-28"
                                value={ip.status}
                                onChange={(v) =>
                                  void handleIpStatus(
                                    ip.id,
                                    v as "warming" | "active" | "paused"
                                  )
                                }
                                options={[
                                  { value: "warming", label: "Warming" },
                                  { value: "active", label: "Active" },
                                  { value: "paused", label: "Paused" },
                                ]}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === "staff" && (
                <div className="space-y-4">
                  <form
                    onSubmit={handleAddStaff}
                    className={`${cardCls} p-4 flex flex-wrap items-center gap-3 text-xs`}
                  >
                    <input
                      type="email"
                      required
                      placeholder="Staff email (e.g. ops@zinqmail.com)"
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                      className={`${inputCls} w-64`}
                    />
                    <ZinqSelect
                      aria-label="Staff role"
                      size="xs"
                      className="min-w-[240px]"
                      value={staffRole}
                      onChange={(v) =>
                        setStaffRole(
                          v as
                            | "trust_safety"
                            | "billing_ops"
                            | "ops_monitor"
                            | "support"
                        )
                      }
                      options={[
                        { value: "support", label: "Support (Read-only)" },
                        { value: "trust_safety", label: "Trust & Safety (Abuse + Suspend)" },
                        { value: "billing_ops", label: "Billing Ops (Plans + Alerts)" },
                        { value: "ops_monitor", label: "Ops Monitor (IPs + Queue + Errors)" },
                      ]}
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl btn-zinq-primary font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Grant Staff Access
                    </button>
                  </form>

                  <div className={`${cardCls} divide-y divide-[var(--env-card-border)]`}>
                    {staff.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[var(--env-muted)]">
                        No staff members added yet. Add a teammate above to grant them monitoring access.
                      </div>
                    ) : (
                      staff.map((s) => (
                        <div key={s.id} className="px-4 py-3 flex items-center justify-between text-xs">
                          <div>
                            <div className="font-semibold">{s.email}</div>
                            <div className="text-[11px] text-[var(--env-muted)]">
                              Role: <span className="font-mono font-semibold">{s.staff_role}</span> · Added by{" "}
                              {s.added_by}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRemoveStaff(s.id)}
                            className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                            title="Revoke access"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {tab === "ops" && (
                <div className="space-y-6">
                  <div className={`${cardCls} p-4 space-y-4`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap gap-4 text-xs">
                        <span>
                          Pending: <strong>{jobCounts.pending || 0}</strong>
                        </span>
                        <span>
                          Processing: <strong>{jobCounts.processing || 0}</strong>
                        </span>
                        <span>
                          Completed: <strong>{jobCounts.completed || 0}</strong>
                        </span>
                        <span className="text-red-600 dark:text-red-400">
                          Dead: <strong>{jobCounts.dead || 0}</strong>
                        </span>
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
                          className="h-8 px-3 rounded-xl btn-zinq-primary text-xs font-semibold cursor-pointer"
                        >
                          Process Queue Now
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)] text-xs">
                      {jobs.length === 0 ? (
                        <div className="py-4 text-center text-[var(--env-muted)]">No recent worker jobs.</div>
                      ) : (
                        jobs.map((j) => (
                          <div key={j.id} className="py-2.5 flex items-center justify-between gap-3">
                            <div>
                              <span className="font-mono font-semibold">{j.job_type}</span>{" "}
                              <span className="text-[var(--env-muted)]">({j.queue})</span>
                              {j.last_error && (
                                <div className="text-[11px] text-red-600 dark:text-red-400">
                                  {j.last_error}
                                </div>
                              )}
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full bg-[var(--env-row-hover)] font-semibold">
                              {j.status} ({j.attempts}/{j.max_attempts})
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className={`${cardCls} overflow-hidden`}>
                    <div className="px-4 py-3 border-b border-[var(--env-card-border)] text-xs font-semibold uppercase tracking-wider text-[var(--env-muted)]">
                      Recent Error Events (Sentry)
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)] text-xs">
                      {errors.length === 0 ? (
                        <div className="p-6 text-center text-[var(--env-muted)]">
                          No errors recorded.
                        </div>
                      ) : (
                        errors.map((err) => (
                          <div key={err.id} className="px-4 py-3">
                            <div className="font-semibold text-red-600 dark:text-red-400">
                              [{err.source}] {err.message}
                            </div>
                            <div className="text-[11px] text-[var(--env-muted)] font-mono mt-0.5">
                              Sentry ID: {err.sentry_event_id} ·{" "}
                              {new Date(err.created_at).toLocaleString()}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
