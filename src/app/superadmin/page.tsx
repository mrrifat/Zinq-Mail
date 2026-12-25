"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ZinqSelect } from "@/components/ZinqSelect";
import {
  Activity,
  AlertTriangle,
  Ban,
  CircleDollarSign,
  Gauge,
  Send,
  UserSearch,
  ArrowLeft,
  Building2,
  ChevronDown,
  ChevronRight,
  Cpu,
  ExternalLink,
  Globe,
  History,
  Mail,
  MailSearch,
  Plus,
  RefreshCw,
  Rocket,
  ShieldAlert,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { UsersPanel } from "@/components/superadmin/UsersPanel";
import { RevenuePanel } from "@/components/superadmin/RevenuePanel";
import { SendingHealthPanel } from "@/components/superadmin/SendingHealthPanel";
import { DeliveryPanel } from "@/components/superadmin/DeliveryPanel";
import { OnboardingPanel, SecurityPanel } from "@/components/superadmin/InsightsPanels";
import { DomainHealthPanel } from "@/components/superadmin/DomainHealthPanel";
import { FreeControlsPanel } from "@/components/superadmin/FreeControlsPanel";
import { SystemPanel } from "@/components/superadmin/SystemPanel";
import { OrgDeleteSection } from "@/components/superadmin/OrgDeleteSection";
import { OrgNotesSection } from "@/components/superadmin/OrgNotesSection";
import { applyZinqTheme, resolveActiveTheme, type ThemeId } from "@/lib/themes";
import { requestFailed, sendRequest } from "@/lib/client-request";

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

interface AuditEntry {
  created_at: string;
  actor_email: string;
  staff_role: string;
  action: string;
  target: string;
  detail: string;
  ip: string;
}

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

type SuperTab =
  | "orgs"
  | "users"
  | "revenue"
  | "sending"
  | "delivery"
  | "onboarding"
  | "security"
  | "domains"
  | "free"
  | "abuse"
  | "ips"
  | "ops"
  | "system"
  | "staff"
  | "activity";

const PLAN_LABELS: Record<string, string> = {
  free: "Free",
  solo: "Solo",
  team: "Team",
  business: "Business",
  scale: "Scale",
  enterprise: "Enterprise",
};

const BILLING_LABELS: Record<string, string> = {
  active: "Active",
  trialing: "Trialing",
  past_due: "Past due",
};

const ROLE_LABELS: Record<string, string> = {
  owner: "Platform owner",
  support: "Support",
  trust_safety: "Trust & safety",
  billing_ops: "Billing ops",
  ops_monitor: "Ops monitor",
};

function formatStorage(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 GB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    const rounded = Math.round(gb * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} GB`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${Math.round(mb)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatActionLabel(action: string): string {
  if (action === "org.updated") return "Changed organisation";
  if (action === "staff.added") return "Added staff";
  if (action === "staff.removed") return "Removed staff";
  if (action === "staff.role_changed") return "Changed staff role";
  if (action === "ip.added") return "Added sending IP";
  if (action === "ip.updated") return "Changed sending IP";
  if (action === "ip.removed") return "Removed sending IP";
  if (action.startsWith("abuse.")) return `Abuse case: ${action.slice(6).replace(/_/g, " ")}`;
  if (action.startsWith("job.")) return `Job: ${action.slice(4).replace(/_/g, " ")}`;
  const more: Record<string, string> = {
    "org.delete_scheduled": "Scheduled organisation deletion",
    "org.delete_cancelled": "Cancelled organisation deletion",
    "support.reset_2fa": "Reset a user's 2FA",
    "support.suspend": "Suspended a user",
    "support.unsuspend": "Switched a user back on",
    "support.clear_rate_limits": "Cleared sign-in limits",
    "support.resend_invite": "Resent an invite",
    "sending.paused": "Paused sending",
    "sending.resumed": "Resumed sending",
    "free.block_added": "Blocked a sign-up source",
    "free.block_removed": "Removed a sign-up block",
    "free.name_reserved": "Reserved a free name",
    "free.name_released": "Released a free name",
    "free.domain_added": "Added a free domain",
    "free.domain_enabled": "Opened sign-ups on a free domain",
    "free.domain_disabled": "Paused sign-ups on a free domain",
    "free.domain_defaulted": "Changed default free domain",
    "free.domain_removed": "Removed a free domain",
    "free.domain_mailgun_checked": "Checked Mailgun for a free domain",
    "free.user_suspend": "Suspended a free user",
    "free.user_unsuspend": "Switched a free user back on",
    "free.user_revoke_sessions": "Ended a free user's sessions",
    "free.user_clear_rate_limits": "Cleared a free user's sign-in limits",
    "free.user_reset_2fa": "Reset a free user's 2FA",
    "free.user_grant_personal": "Granted Zinq Personal to a free user",
    "free.user_revoke_personal": "Ended granted Zinq Personal",
    "free.user_set_quota": "Changed a free user's storage quota",
    "free.user_schedule_delete": "Scheduled a free user for deletion",
    "free.user_cancel_delete": "Cancelled a free user's deletion",
    "free.user_purged": "Permanently deleted a free user",
    "announcement.created": "Published a notice",
    "announcement.ended": "Ended a notice",
  };
  if (more[action]) return more[action];
  return action;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SuperAdminPage() {
  const [themeId, setThemeId] = useState<ThemeId>("zinq-light");
  const [tab, setTab] = useState<SuperTab>("orgs");
  const [me, setMe] = useState<{
    email: string;
    staffRole: string;
    permissions: string[];
  } | null>(null);
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [orgQuery, setOrgQuery] = useState("");
  const [orgFilter, setOrgFilter] = useState<"all" | "active" | "suspended" | "free" | "paid">("all");
  const [selectedOrgId, setSelectedOrgId] = useState<string>("");
  const [draftPlan, setDraftPlan] = useState<string>("team");
  const [draftBilling, setDraftBilling] = useState<string>("active");

  const [cases, setCases] = useState<AbuseCaseItem[]>([]);
  const [alerts, setAlerts] = useState<BillingAlertItem[]>([]);
  const [ips, setIps] = useState<SendingIpItem[]>([]);
  const [jobCounts, setJobCounts] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<WorkerJobItem[]>([]);
  const [errors, setErrors] = useState<ErrorEventItem[]>([]);
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditAllowed, setAuditAllowed] = useState<boolean>(false);
  const [expandedAuditIdx, setExpandedAuditIdx] = useState<number | null>(null);
  const [deniedSections, setDeniedSections] = useState<Record<string, boolean>>({});
  const [blockedReason, setBlockedReason] = useState<"2fa" | "ip" | null>(null);

  const [newIp, setNewIp] = useState("");
  const [newPool, setNewPool] = useState<"free" | "paid">("paid");
  const [newWarmup, setNewWarmup] = useState(true);

  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState<
    "trust_safety" | "billing_ops" | "ops_monitor" | "support"
  >("support");

  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [staffRes, orgsRes, abuseRes, ipsRes, jobsRes, errRes, auditRes] = await Promise.all([
        fetch("/api/superadmin/staff"),
        fetch("/api/superadmin/orgs"),
        fetch("/api/superadmin/abuse"),
        fetch("/api/superadmin/ips"),
        fetch("/api/admin/jobs"),
        fetch("/api/monitoring/errors"),
        fetch("/api/superadmin/audit"),
      ]);

      const denied: Record<string, boolean> = {};

      if (staffRes.ok) {
        const staffData = await staffRes.json();
        setMe(staffData.me || null);
        setStaff(staffData.staff || []);
      } else if (staffRes.status === 403) {
        denied.staff = true;
        const body = (await staffRes.json().catch(() => null)) as { error?: string } | null;
        const msg = body?.error || "";
        setBlockedReason(/2FA|passkey/i.test(msg) ? "2fa" : /allow-list/i.test(msg) ? "ip" : null);
      }
      if (staffRes.ok) setBlockedReason(null);

      if (orgsRes.ok) {
        const data = await orgsRes.json();
        setOrgs(data.orgs || []);
      } else if (orgsRes.status === 403) {
        denied.orgs = true;
      }

      if (abuseRes.ok) {
        const ad = await abuseRes.json();
        setCases(ad.cases || []);
        setAlerts(ad.billingAlerts || []);
      } else if (abuseRes.status === 403) {
        denied.abuse = true;
      }

      if (ipsRes.ok) {
        const idata = await ipsRes.json();
        setIps(idata.ips || []);
      } else if (ipsRes.status === 403) {
        denied.ips = true;
      }

      if (jobsRes.ok) {
        const jdata = await jobsRes.json();
        setJobCounts(jdata.counts || {});
        setJobs(jdata.recentJobs || []);
      } else if (jobsRes.status === 403) {
        denied.ops = true;
      }

      if (errRes.ok) {
        const edata = await errRes.json();
        setErrors(edata.errors || []);
      }

      if (auditRes.ok) {
        const aud = await auditRes.json();
        setAuditEntries(aud.entries || []);
        setAuditAllowed(true);
      } else {
        setAuditAllowed(false);
        if (auditRes.status === 403) denied.activity = true;
      }

      setDeniedSections(denied);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const active = resolveActiveTheme();
    applyZinqTheme(active);
    const t = setTimeout(() => {
      setThemeId(active);
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const can = (perm: string) => Boolean(me?.permissions.includes(perm));

  const selectedOrg = useMemo(
    () => orgs.find((o) => o.id === selectedOrgId) || null,
    [orgs, selectedOrgId]
  );

  function openOrgDrawer(o: SuperOrgRow) {
    setSelectedOrgId(o.id);
    setDraftPlan(o.plan_id);
    setDraftBilling(o.billing_status || "active");
  }

  async function updateOrg(orgId: string, patch: Record<string, string>) {
    const res = await sendRequest("/api/superadmin/orgs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, ...patch }),
    });
    if (await requestFailed(res, "The change was not saved. Please try again.")) return;
    await load();
  }

  async function handleAbuseAction(
    caseId: string,
    action: "investigating" | "resolve" | "suspend" | "unsuspend"
  ) {
    const res = await sendRequest("/api/superadmin/abuse", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caseId, action }),
    });
    if (await requestFailed(res, "The change was not saved. Please try again.")) return;
    await load();
  }

  async function handleAddIp(e: React.FormEvent) {
    e.preventDefault();
    if (!newIp.trim()) return;
    const res = await sendRequest("/api/superadmin/ips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ipAddress: newIp.trim(),
        pool: newPool,
        startWarmup: newWarmup,
      }),
    });
    if (await requestFailed(res, "The change was not saved. Please try again.")) return;
    if (res.ok) {
      setNewIp("");
      await load();
    }
  }

  async function handleIpStatus(id: string, status: "warming" | "active" | "paused") {
    const res = await sendRequest("/api/superadmin/ips", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (await requestFailed(res, "The change was not saved. Please try again.")) return;
    await load();
  }

  async function handleDeleteIp(id: string) {
    const res = await sendRequest(`/api/superadmin/ips?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (await requestFailed(res, "The change was not saved. Please try again.")) return;
    await load();
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffEmail.trim()) return;
    const res = await sendRequest("/api/superadmin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: staffEmail.trim(), staffRole }),
    });
    if (await requestFailed(res, "The change was not saved. Please try again.")) return;
    if (res.ok) {
      setStaffEmail("");
      await load();
    }
  }

  async function handleRemoveStaff(id: string) {
    const res = await sendRequest(`/api/superadmin/staff?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (await requestFailed(res, "The change was not saved. Please try again.")) return;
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

  const orgAuditEntries = useMemo(() => {
    if (!selectedOrg) return [];
    return auditEntries.filter((e) => e.target === selectedOrg.id).slice(0, 10);
  }, [auditEntries, selectedOrg]);

  const totalSendsToday = orgs.reduce((s, o) => s + Number(o.sends_today || 0), 0);
  const totalMailboxes = orgs.reduce((s, o) => s + Number(o.mailbox_count || 0), 0);
  const openAbuseCount = cases.filter((c) => c.status === "open").length;
  const activeAlertsCount = alerts.filter((a) => !a.acknowledged).length;

  // The sidebar now sits on the page canvas in every colour theme, so the logo follows light/dark mode only.
  const isLightSidebar = true;

  const navItems: Array<{
    key: SuperTab;
    label: string;
    Icon: React.ElementType;
    badge?: string;
    allowed: boolean;
  }> = [
    { key: "orgs", label: "Organisations", Icon: Building2, badge: String(orgs.length), allowed: true },
    { key: "users", label: "Users", Icon: UserSearch, allowed: !me || can("orgs:read") },
    { key: "onboarding", label: "Onboarding", Icon: Rocket, allowed: !me || can("orgs:read") },
    { key: "revenue", label: "Revenue", Icon: CircleDollarSign, allowed: !me || can("billing:read") },
    { key: "sending", label: "Sending health", Icon: Send, allowed: !me || can("abuse:read") },
    { key: "delivery", label: "Email log", Icon: MailSearch, allowed: !me || can("abuse:read") },
    { key: "security", label: "Security", Icon: ShieldAlert, allowed: !me || can("abuse:read") },
    { key: "domains", label: "Domains & blocklists", Icon: Globe, allowed: !me || can("ops:read") },
    { key: "free", label: "Free mail", Icon: Ban, allowed: !me || can("abuse:read") },
    {
      key: "abuse",
      label: "Abuse & billing",
      Icon: AlertTriangle,
      badge: openAbuseCount > 0 ? String(openAbuseCount) : undefined,
      allowed: !me || can("abuse:read") || can("billing:read"),
    },
    {
      key: "ips",
      label: "Sending IPs",
      Icon: Server,
      badge: ips.length > 0 ? String(ips.length) : undefined,
      // Hidden while outgoing mail goes through Mailgun; keep code for future own-IP sending.
      allowed: false && (!me || can("ips:read")),
    },
    {
      key: "ops",
      label: "Queue & errors",
      Icon: Cpu,
      badge: errors.length > 0 ? String(errors.length) : undefined,
      allowed: !me || can("ops:read"),
    },
    { key: "system", label: "System", Icon: Gauge, allowed: !me || can("ops:read") },
    {
      key: "staff",
      label: "Platform staff",
      Icon: Users,
      badge: staff.length > 0 ? String(staff.length) : undefined,
      allowed: !me || can("staff:manage"),
    },
    {
      key: "activity",
      label: "Activity",
      Icon: History,
      allowed: auditAllowed,
    },
  ];

  const cardCls =
    "rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)]";
  const inputCls =
    "h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs placeholder:text-[var(--env-muted)] zinq-input-focus";

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex text-[var(--env-text)] "
    >
      {/* Left Sidebar (Desktop) */}
      <aside
        style={{
          backgroundColor: "var(--env-sidebar-bg)",
          color: "var(--env-sidebar-fg)",
          borderColor: "var(--env-sidebar-border)",
        }}
        className="hidden lg:flex w-[236px] shrink-0 flex-col sticky top-0 h-screen"
      >
        <div className="px-4 pt-4 pb-3 flex items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {isLightSidebar ? (
            <>
              <img
                src="/zinq-logo.svg"
                alt="Zinq Mail"
                className="h-[22px] w-auto dark:hidden"
              />
              <img
                src="/zinq-logo-dark.svg"
                alt="Zinq Mail"
                className="h-[22px] w-auto hidden dark:block"
              />
            </>
          ) : (
            <img
              src="/zinq-logo-dark.svg"
              alt="Zinq Mail"
              className="h-[22px] w-auto"
            />
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5" aria-label="Platform sections">
          {navItems
            .filter((n) => n.allowed)
            .map(({ key, label, Icon, badge }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  style={active ? { backgroundColor: "var(--env-card-bg)", boxShadow: "var(--sl-shadow-soft)" } : undefined}
                  className={`w-full h-9 px-3 rounded-full flex items-center gap-2.5 text-[13px] font-medium transition duration-200 cursor-pointer ${
                    active
                      ? "text-[var(--env-accent-ink)]"
                      : "text-[var(--env-sidebar-muted)] hover:bg-[var(--env-sidebar-hover)] hover:text-[var(--env-sidebar-fg)]"
                  }`}
                >
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 ${
                      active ? "text-[var(--env-accent-ink)]" : "opacity-75"
                    }`}
                    strokeWidth={1.75}
                  />
                  <span className="flex-1 text-left truncate">{label}</span>
                  {badge && (
                    <span className="text-[12px] tabular-nums text-[var(--env-sidebar-muted)]">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        <div
          className="p-3 space-y-0.5 text-[13px]"
        >
          <Link
            href="/admin"
            className="h-8 px-2.5 rounded-full flex items-center gap-2.5 text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] transition"
          >
            <ShieldCheck className="h-[18px] w-[18px] opacity-75" strokeWidth={1.75} />
            <span className="flex-1">Org admin</span>
          </Link>
          <Link
            href="/status"
            className="h-8 px-2.5 rounded-full flex items-center gap-2.5 text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] transition"
          >
            <Activity className="h-[18px] w-[18px] opacity-75" strokeWidth={1.75} />
            <span className="flex-1">Status page</span>
          </Link>
          <Link
            href="/"
            className="h-8 px-2.5 rounded-full flex items-center gap-2.5 text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] transition"
          >
            <Mail className="h-[18px] w-[18px] opacity-75" strokeWidth={1.75} />
            <span className="flex-1">Open webmail</span>
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={{ backgroundColor: "var(--env-canvas-bg)" }}
          className="sticky top-0 z-20 h-14 px-4 lg:pl-2 lg:pr-5 flex items-center justify-between gap-3 shrink-0"
        >
          <div className="min-w-0">
            <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em] truncate">
              Platform
            </h1>
            {me && (
              <p className="text-[13px] text-[var(--env-muted)] truncate">
                Signed in as {me.email} · {ROLE_LABELS[me.staffRole] || me.staffRole}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void load()}
              style={{ borderColor: "var(--env-card-border)" }}
              className="h-9 px-3.5 rounded-full border bg-[var(--env-card-bg)] text-[13px] font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer sl-shadow-soft"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <Link
              href="/"
              style={{ borderColor: "var(--env-card-border)" }}
              className="lg:hidden h-8 px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Mail
            </Link>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        {!loading && (
          <div
            className="lg:hidden px-3 pb-2.5 flex gap-1 overflow-x-auto"
          >
            {navItems
              .filter((n) => n.allowed)
              .map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  style={tab === key ? { backgroundColor: "var(--env-card-bg)", boxShadow: "var(--sl-shadow-soft)" } : undefined}
                  className={`h-9 px-3.5 rounded-full text-[13px] font-medium whitespace-nowrap cursor-pointer transition duration-200 ${
                    tab === key ? "text-[var(--env-accent-ink)]" : "text-[var(--env-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
          </div>
        )}

        <main
          style={{ backgroundColor: "var(--env-card-bg)", boxShadow: "var(--sl-shadow-soft)" }}
          className="flex-1 mx-2 mb-2 sm:mx-3 sm:mb-3 lg:ml-0 min-w-0 rounded-3xl px-4 py-5 sm:px-5 lg:px-6 lg:py-6"
        >
          <div className="zinq-console zinq-surface-enter max-w-6xl w-full mx-auto space-y-5" key={tab}>
          {loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-10 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)]" />
              <div className="h-64 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)]" />
            </div>
          ) : blockedReason ? (
            <div className="max-w-xl px-5 py-4 rounded-lg bg-[var(--env-card-bg)] border border-[var(--env-card-border)] space-y-2">
              <h2 className="text-[15px] font-semibold text-[var(--env-text)]">
                {blockedReason === "2fa" ? "Turn on two-step sign-in to open Platform admin" : "Platform admin is closed to this network"}
              </h2>
              <p className="text-[13.5px] text-[var(--env-muted)]">
                {blockedReason === "2fa"
                  ? "Platform admin can see every customer, so it needs an authenticator app or a passkey on your account. Add one, then come back and press Refresh."
                  : "Platform admin only opens from the IP addresses on its allow-list. Connect from an allowed network, then press Refresh."}
              </p>
              {blockedReason === "2fa" && (
                <Link
                  href="/settings?tab=security"
                  className="inline-flex h-9 items-center rounded-full bg-[var(--env-accent)] px-3.5 text-[13px] font-medium text-[var(--env-on-accent)] hover:bg-[var(--env-accent-hover)]"
                >
                  Open security settings
                </Link>
              )}
            </div>
          ) : (
            <>
              {/* Summary line */}
              <div className="px-4 py-3 rounded-2xl bg-[var(--sl-muted)] flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] tabular-nums text-[var(--env-muted)]">
                <span>
                  <span className="font-semibold text-[var(--env-text)]">{orgs.length}</span>{" "}
                  {orgs.length === 1 ? "organisation" : "organisations"}
                </span>
                <span aria-hidden className="opacity-40">·</span>
                <span>
                  <span className="font-semibold text-[var(--env-text)]">{totalMailboxes}</span>{" "}
                  {totalMailboxes === 1 ? "mailbox" : "mailboxes"}
                </span>
                <span aria-hidden className="opacity-40">·</span>
                <span>
                  <span className="font-semibold text-[var(--env-text)]">{totalSendsToday}</span>{" "}
                  {totalSendsToday === 1 ? "send today" : "sends today"}
                </span>
                <span aria-hidden className="opacity-40">·</span>
                <span>
                  <span
                    className={`font-semibold ${
                      openAbuseCount > 0
                        ? "text-[var(--env-danger)]"
                        : "text-[var(--env-text)] "
                    }`}
                  >
                    {openAbuseCount}
                  </span>{" "}
                  open abuse {openAbuseCount === 1 ? "case" : "cases"}
                </span>
                <span aria-hidden className="opacity-40">·</span>
                <span>
                  <span
                    className={`font-semibold ${
                      activeAlertsCount > 0
                        ? "text-[var(--env-warning)]"
                        : "text-[var(--env-text)] "
                    }`}
                  >
                    {activeAlertsCount}
                  </span>{" "}
                  billing {activeAlertsCount === 1 ? "alert" : "alerts"}
                </span>
              </div>

              {tab === "orgs" && (
                deniedSections.orgs ? (
                  <p className="text-[13px] text-[var(--env-muted)]">You don&apos;t have access to this section.</p>
                ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="relative w-full sm:w-72">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--env-muted)]" />
                      <input
                        type="search"
                        value={orgQuery}
                        onChange={(e) => setOrgQuery(e.target.value)}
                        placeholder="Search organisation, slug, or plan"
                        className={`${inputCls} w-full pl-8`}
                      />
                    </div>
                    <div
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="inline-flex rounded-full border p-0.5 bg-[var(--env-row-hover)] text-xs"
                    >
                      {(["all", "active", "suspended", "free", "paid"] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setOrgFilter(f)}
                          style={
                            orgFilter === f
                              ? { backgroundColor: "var(--env-card-bg)" }
                              : undefined
                          }
                          className={`px-2.5 py-1 rounded-full capitalize cursor-pointer transition ${
                            orgFilter === f
                              ? "font-medium text-[var(--env-text)] "
                              : "text-[var(--env-muted)] hover:text-current"
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={`${cardCls} overflow-x-auto`}>
                    <table className="w-full text-left text-[13px]">
                      <thead className="border-b border-[var(--env-card-border)] text-[12px] text-[var(--env-muted)]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Organisation</th>
                          <th className="px-4 py-3 font-medium">Plan</th>
                          <th className="px-4 py-3 font-medium">Billing</th>
                          <th className="px-4 py-3 font-medium">Mailboxes</th>
                          <th className="px-4 py-3 font-medium">Pooled storage</th>
                          <th className="px-4 py-3 font-medium">Sends today</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--env-card-border)]">
                        {filteredOrgs.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-[13px] text-[var(--env-muted)]">
                              No organisations match this filter.
                            </td>
                          </tr>
                        ) : (
                          filteredOrgs.map((o) => {
                            const mbText =
                              o.max_mailboxes <= 0
                                ? `${o.mailbox_count} (no limit)`
                                : `${o.mailbox_count} of ${o.max_mailboxes}`;
                            return (
                              <tr
                                key={o.id}
                                onClick={() => openOrgDrawer(o)}
                                className="hover:bg-[var(--env-row-hover)] transition cursor-pointer"
                              >
                                <td className="px-4 py-3">
                                  <div className="font-medium text-[var(--env-text)]">{o.name}</div>
                                  <div className="text-[12px] text-[var(--env-muted)]">
                                    {o.slug} · {o.domain_count} {o.domain_count === 1 ? "domain" : "domains"}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  {PLAN_LABELS[o.plan_id] || o.plan_id}
                                </td>
                                <td className="px-4 py-3 text-[var(--env-muted)]">
                                  {BILLING_LABELS[o.billing_status || "active"] || o.billing_status}
                                </td>
                                <td className="px-4 py-3 tabular-nums">{mbText}</td>
                                <td className="px-4 py-3 tabular-nums">
                                  {formatStorage(o.storage_used_bytes)} of {formatStorage(o.pooled_quota_bytes)}
                                </td>
                                <td className="px-4 py-3 tabular-nums">{o.sends_today}</td>
                                <td className="px-4 py-3">
                                  <span
                                    className={`text-[12.5px] font-medium ${
                                      o.status === "suspended"
                                        ? "text-[var(--env-danger)]"
                                        : "text-[var(--env-success)]"
                                    }`}
                                  >
                                    {o.status === "suspended" ? "Suspended" : "Active"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                )
              )}

              {tab === "abuse" && (
                deniedSections.abuse ? (
                  <p className="text-[13px] text-[var(--env-muted)]">You don&apos;t have access to this section.</p>
                ) : (
                <div className="space-y-6">
                  <div className={`${cardCls} overflow-hidden`}>
                    <div className="px-4 py-3 border-b border-[var(--env-card-border)] flex items-center justify-between">
                      <h2 className="text-[14px] font-semibold">Abuse cases</h2>
                      {can("abuse:write") && (
                        <button
                          type="button"
                          onClick={() =>
                            void sendRequest("/api/superadmin/abuse", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ action: "scan" }),
                            }).then(async (res) => {
                              if (!(await requestFailed(res, "That did not work. Please try again."))) await load();
                            })
                          }
                          className="h-8 px-3 rounded-full sl-btn-primary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Scan signals
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)]">
                      {cases.length === 0 ? (
                        <p className="p-6 text-[13px] text-[var(--env-muted)]">
                          No open abuse cases
                        </p>
                      ) : (
                        cases.map((c) => (
                          <div
                            key={c.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]"
                          >
                            <div>
                              <div className="font-medium">
                                {c.email || "System"} · {c.reason}
                              </div>
                              <div className="text-[12px] text-[var(--env-muted)] mt-0.5">
                                Severity: {c.severity} · Status: {c.status} · {formatTimestamp(c.created_at)}
                              </div>
                            </div>
                            {can("abuse:write") && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmState({
                                      title: "Suspend user?",
                                      message: `Suspend ${c.email || "this account"} for: ${c.reason}?`,
                                      confirmLabel: "Suspend user",
                                      danger: true,
                                      onConfirm: () => handleAbuseAction(c.id, "suspend"),
                                    })
                                  }
                                  className="h-7 px-2.5 rounded-full bg-[var(--env-danger-solid)] text-white text-xs font-medium cursor-pointer"
                                >
                                  Suspend user
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleAbuseAction(c.id, "resolve")}
                                  className="h-7 px-2.5 rounded-full border border-[var(--env-card-border)] text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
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
                    <div className="px-4 py-3 border-b border-[var(--env-card-border)]">
                      <h2 className="text-[14px] font-semibold">Billing alerts</h2>
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)]">
                      {alerts.length === 0 ? (
                        <p className="p-6 text-[13px] text-[var(--env-muted)]">
                          No billing alerts
                        </p>
                      ) : (
                        alerts.map((a) => (
                          <div
                            key={a.id}
                            className="px-4 py-3 text-[13px] flex items-center justify-between gap-3"
                          >
                            <div>
                              <div className="font-medium">{a.message}</div>
                              <div className="text-[12px] text-[var(--env-muted)]">
                                {a.alert_type} · Threshold {a.threshold_pct}%
                              </div>
                            </div>
                            <span className="text-[12px] font-medium text-[var(--env-warning)]">
                              {a.acknowledged ? "Acknowledged" : "Active"}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
                )
              )}

              {tab === "ips" && (
                deniedSections.ips ? (
                  <p className="text-[13px] text-[var(--env-muted)]">You don&apos;t have access to this section.</p>
                ) : (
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
                        aria-label="IP pool"
                        size="xs"
                        className="w-32"
                        value={newPool}
                        onChange={(v) => setNewPool(v as "free" | "paid")}
                        options={[
                          { value: "paid", label: "Paid pool" },
                          { value: "free", label: "Free pool" },
                        ]}
                      />
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[13px]">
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
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full sl-btn-primary text-[13px] font-medium cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add sending IP
                      </button>
                    </form>
                  )}

                  <div className={`${cardCls} overflow-x-auto`}>
                    <table className="w-full text-left text-[13px]">
                      <thead className="border-b border-[var(--env-card-border)] text-[12px] text-[var(--env-muted)]">
                        <tr>
                          <th className="px-4 py-3 font-medium">IP address</th>
                          <th className="px-4 py-3 font-medium">Pool</th>
                          <th className="px-4 py-3 font-medium">Warm-up stage</th>
                          <th className="px-4 py-3 font-medium">Sent today</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          {can("ips:write") && <th className="px-4 py-3 font-medium text-right">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--env-card-border)]">
                        {ips.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-6 text-[13px] text-[var(--env-muted)]">
                              No sending IPs added
                            </td>
                          </tr>
                        ) : (
                          ips.map((ip) => (
                            <tr key={ip.id} className="hover:bg-[var(--env-row-hover)] transition">
                              <td className="px-4 py-3 font-mono font-medium">{ip.ip_address}</td>
                              <td className="px-4 py-3 capitalize">{ip.pool}</td>
                              <td className="px-4 py-3 tabular-nums">Stage {ip.warmup_stage} of 6</td>
                              <td className="px-4 py-3 tabular-nums">
                                {ip.sent_today} of {ip.daily_limit}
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
                              {can("ips:write") && (
                                <td className="px-4 py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmState({
                                        title: "Remove sending IP?",
                                        message: `Remove ${ip.ip_address} from the ${ip.pool} pool? Outbound mail will stop using this IP.`,
                                        confirmLabel: "Remove IP",
                                        danger: true,
                                        onConfirm: () => handleDeleteIp(ip.id),
                                      })
                                    }
                                    className="p-1.5 rounded-lg text-[var(--env-danger)] hover:bg-red-500/10 cursor-pointer"
                                    title="Remove sending IP"
                                    aria-label={`Remove ${ip.ip_address}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                )
              )}

              {tab === "ops" && (
                deniedSections.ops ? (
                  <p className="text-[13px] text-[var(--env-muted)]">You don&apos;t have access to this section.</p>
                ) : (
                <div className="space-y-6">
                  <div className={`${cardCls} p-4 space-y-4`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap gap-4 text-[13px] tabular-nums">
                        <span>
                          Pending: <strong>{jobCounts.pending || 0}</strong>
                        </span>
                        <span>
                          Processing: <strong>{jobCounts.processing || 0}</strong>
                        </span>
                        <span>
                          Completed: <strong>{jobCounts.completed || 0}</strong>
                        </span>
                        <span className={jobCounts.dead ? "text-[var(--env-danger)]" : ""}>
                          Dead: <strong>{jobCounts.dead || 0}</strong>
                        </span>
                      </div>
                      {can("ops:write") && (
                        <button
                          type="button"
                          onClick={() =>
                            void sendRequest("/api/admin/jobs", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ action: "process" }),
                            }).then(async (res) => {
                              if (!(await requestFailed(res, "That did not work. Please try again."))) await load();
                            })
                          }
                          className="h-8 px-3 rounded-full sl-btn-primary text-xs font-medium cursor-pointer"
                        >
                          Process queue now
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)] text-[13px]">
                      {jobs.length === 0 ? (
                        <p className="py-4 text-[var(--env-muted)]">No recent worker jobs</p>
                      ) : (
                        jobs.map((j) => (
                          <div key={j.id} className="py-2.5 flex items-center justify-between gap-3">
                            <div>
                              <span className="font-medium">{j.job_type}</span>{" "}
                              <span className="text-[var(--env-muted)]">({j.queue})</span>
                              {j.last_error && (
                                <div className="text-[12px] text-[var(--env-danger)]">
                                  {j.last_error}
                                </div>
                              )}
                            </div>
                            <span className="text-[12px] text-[var(--env-muted)] tabular-nums">
                              {j.status} ({j.attempts}/{j.max_attempts})
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className={`${cardCls} overflow-hidden`}>
                    <div className="px-4 py-3 border-b border-[var(--env-card-border)]">
                      <h2 className="text-[14px] font-semibold">Recent errors</h2>
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)] text-[13px]">
                      {errors.length === 0 ? (
                        <p className="p-6 text-[var(--env-muted)]">
                          No errors recorded
                        </p>
                      ) : (
                        errors.map((err) => (
                          <div key={err.id} className="px-4 py-3">
                            <div className="font-medium text-[var(--env-danger)]">
                              [{err.source}] {err.message}
                            </div>
                            <div className="text-[12px] text-[var(--env-muted)] mt-0.5">
                              {formatTimestamp(err.created_at)}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
                )
              )}

              {tab === "staff" && (
                deniedSections.staff ? (
                  <p className="text-[13px] text-[var(--env-muted)]">You don&apos;t have access to this section.</p>
                ) : (
                <div className="space-y-4">
                  <form
                    onSubmit={handleAddStaff}
                    className={`${cardCls} p-4 flex flex-wrap items-center gap-3 text-xs`}
                  >
                    <input
                      type="email"
                      required
                      placeholder="Staff email address"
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
                        { value: "support", label: "Support", description: "Read-only" },
                        { value: "trust_safety", label: "Trust & safety", description: "Abuse + suspend" },
                        { value: "billing_ops", label: "Billing ops", description: "Plans + alerts" },
                        { value: "ops_monitor", label: "Ops monitor", description: "IPs + queue + errors" },
                      ]}
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full sl-btn-primary text-[13px] font-medium cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add staff
                    </button>
                  </form>

                  <div className={`${cardCls} divide-y divide-[var(--env-card-border)]`}>
                    {staff.length === 0 ? (
                      <p className="p-6 text-[13px] text-[var(--env-muted)]">
                        No staff members added
                      </p>
                    ) : (
                      staff.map((s) => (
                        <div key={s.id} className="px-4 py-3 flex items-center justify-between text-[13px]">
                          <div>
                            <div className="font-medium">{s.email}</div>
                            <div className="text-[12px] text-[var(--env-muted)]">
                              {ROLE_LABELS[s.staff_role] || s.staff_role} · Added by {s.added_by}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: "Remove staff member?",
                                message: `Remove ${s.email} from platform staff? They will no longer be able to open the Platform console.`,
                                confirmLabel: "Remove staff",
                                danger: true,
                                onConfirm: () => handleRemoveStaff(s.id),
                              })
                            }
                            className="p-1.5 rounded-lg text-[var(--env-danger)] hover:bg-red-500/10 cursor-pointer"
                            title="Remove staff access"
                            aria-label={`Remove ${s.email}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                )
              )}

              {tab === "users" && me && (
                <UsersPanel canWrite={can("orgs:write")} isPlatformOwner={me.staffRole === "owner"} />
              )}
              {tab === "revenue" && me && <RevenuePanel />}
              {tab === "sending" && me && <SendingHealthPanel canWrite={can("abuse:write")} />}
              {tab === "delivery" && me && <DeliveryPanel canWrite={can("abuse:write")} />}
              {tab === "onboarding" && me && <OnboardingPanel />}
              {tab === "security" && me && <SecurityPanel />}
              {tab === "domains" && me && <DomainHealthPanel />}
              {tab === "free" && me && (
                <FreeControlsPanel
                  canWrite={can("abuse:write")}
                  canWriteUsers={can("orgs:write")}
                  canWriteBilling={can("billing:write")}
                />
              )}
              {tab === "system" && me && <SystemPanel canWriteAnnouncements={can("ops:write")} />}

              {tab === "activity" && (
                deniedSections.activity ? (
                  <p className="text-[13px] text-[var(--env-muted)]">You don&apos;t have access to this section.</p>
                ) : (
                <div className={`${cardCls} overflow-x-auto`}>
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-[var(--env-card-border)] text-[12px] text-[var(--env-muted)]">
                      <tr>
                        <th className="w-8 px-3 py-3" />
                        <th className="px-4 py-3 font-medium">Time</th>
                        <th className="px-4 py-3 font-medium">Who</th>
                        <th className="px-4 py-3 font-medium">Action</th>
                        <th className="px-4 py-3 font-medium">Target</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--env-card-border)]">
                      {auditEntries.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-[13px] text-[var(--env-muted)]">
                            No activity yet
                          </td>
                        </tr>
                      ) : (
                        auditEntries.map((entry, idx) => {
                          const expanded = expandedAuditIdx === idx;
                          const hasDetail = Boolean(entry.detail && entry.detail !== "{}");
                          const targetOrg = orgs.find((o) => o.id === entry.target);
                          return (
                            <React.Fragment key={`${entry.created_at}-${idx}`}>
                              <tr
                                onClick={() => hasDetail && setExpandedAuditIdx(expanded ? null : idx)}
                                className={hasDetail ? "hover:bg-[var(--env-row-hover)] cursor-pointer transition" : ""}
                              >
                                <td className="px-3 py-3 text-[var(--env-muted)]">
                                  {hasDetail && (expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />)}
                                </td>
                                <td className="px-4 py-3 tabular-nums text-[var(--env-muted)] whitespace-nowrap">
                                  {formatTimestamp(entry.created_at)}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-medium">{entry.actor_email}</div>
                                  <div className="text-[12px] text-[var(--env-muted)]">
                                    {ROLE_LABELS[entry.staff_role] || entry.staff_role}
                                  </div>
                                </td>
                                <td className="px-4 py-3 font-medium">
                                  {formatActionLabel(entry.action)}
                                </td>
                                <td className="px-4 py-3 text-[var(--env-muted)]">
                                  {targetOrg ? targetOrg.name : entry.target || "-"}
                                </td>
                              </tr>
                              {expanded && hasDetail && (
                                <tr className="bg-[var(--env-row-hover)]">
                                  <td colSpan={5} className="px-4 py-3">
                                    <pre className="font-mono text-[12px] text-[var(--env-muted)] whitespace-pre-wrap break-all">
                                      {entry.detail}
                                    </pre>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                )
              )}
            </>
          )}
          </div>
        </main>
      </div>

      {/* Org Detail Drawer */}
      {selectedOrg && (
        <div className="zinq-drawer fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setSelectedOrgId("")}>
          <aside
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="w-full max-w-md h-full border-l shadow-[0_8px_24px_rgba(17,24,39,0.12)] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            aria-label={`Details for ${selectedOrg.name}`}
          >
            <div className="px-5 py-4 border-b border-[var(--env-card-border)] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[16px] font-semibold truncate">{selectedOrg.name}</h2>
                <p className="text-[13px] text-[var(--env-muted)] truncate">
                  {selectedOrg.slug} · {selectedOrg.domain_count} {selectedOrg.domain_count === 1 ? "domain" : "domains"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrgId("")}
                className="p-1.5 rounded-lg text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6 text-[13px]">
              <dl className="grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-[12px] text-[var(--env-muted)]">Plan</dt>
                  <dd className="mt-0.5 font-medium">{PLAN_LABELS[selectedOrg.plan_id] || selectedOrg.plan_id}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--env-muted)]">Billing status</dt>
                  <dd className="mt-0.5 font-medium">
                    {BILLING_LABELS[selectedOrg.billing_status || "active"] || selectedOrg.billing_status}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--env-muted)]">Mailboxes</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {selectedOrg.max_mailboxes <= 0
                      ? `${selectedOrg.mailbox_count} (no limit)`
                      : `${selectedOrg.mailbox_count} of ${selectedOrg.max_mailboxes}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--env-muted)]">Pooled storage</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {formatStorage(selectedOrg.storage_used_bytes)} of {formatStorage(selectedOrg.pooled_quota_bytes)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--env-muted)]">Sends today</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">{selectedOrg.sends_today}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--env-muted)]">Status</dt>
                  <dd
                    className={`mt-0.5 font-medium ${
                      selectedOrg.status === "suspended"
                        ? "text-[var(--env-danger)]"
                        : "text-[var(--env-success)]"
                    }`}
                  >
                    {selectedOrg.status === "suspended" ? "Suspended" : "Active"}
                  </dd>
                </div>
              </dl>

              {can("orgs:write") && (
                <div className="pt-5 border-t border-[var(--env-card-border)] space-y-4">
                  <h3 className="text-[14px] font-semibold">Manage organisation</h3>

                  <div className="space-y-2">
                    <label className="block text-[12px] font-medium text-[var(--env-muted)]">
                      Plan
                    </label>
                    <div className="flex items-center gap-2">
                      <ZinqSelect
                        aria-label="Select plan"
                        size="sm"
                        className="flex-1"
                        value={draftPlan}
                        onChange={setDraftPlan}
                        options={[
                          { value: "free", label: "Free" },
                          { value: "solo", label: "Solo ($4)" },
                          { value: "team", label: "Team ($19)" },
                          { value: "business", label: "Business ($49)" },
                          { value: "scale", label: "Scale ($149)" },
                          { value: "enterprise", label: "Enterprise ($499+)" },
                        ]}
                      />
                      <button
                        type="button"
                        disabled={draftPlan === selectedOrg.plan_id}
                        onClick={() =>
                          setConfirmState({
                            title: "Change plan?",
                            message: `Change ${selectedOrg.name} from ${PLAN_LABELS[selectedOrg.plan_id] || selectedOrg.plan_id} to ${PLAN_LABELS[draftPlan] || draftPlan}? This changes what they are billed.`,
                            confirmLabel: "Change plan",
                            onConfirm: () => updateOrg(selectedOrg.id, { planId: draftPlan }),
                          })
                        }
                        className="h-9 px-3 rounded-full sl-btn-primary text-xs font-medium cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-[12px] font-medium text-[var(--env-muted)]">
                      Billing status
                    </label>
                    <div className="flex items-center gap-2">
                      <ZinqSelect
                        aria-label="Select billing status"
                        size="sm"
                        className="flex-1"
                        value={draftBilling}
                        onChange={setDraftBilling}
                        options={[
                          { value: "active", label: "Active" },
                          { value: "trialing", label: "Trialing" },
                          { value: "past_due", label: "Past due" },
                        ]}
                      />
                      <button
                        type="button"
                        disabled={draftBilling === (selectedOrg.billing_status || "active")}
                        onClick={() =>
                          setConfirmState({
                            title: "Change billing status?",
                            message: `Change ${selectedOrg.name} billing status from ${BILLING_LABELS[selectedOrg.billing_status || "active"] || selectedOrg.billing_status} to ${BILLING_LABELS[draftBilling] || draftBilling}?`,
                            confirmLabel: "Save billing status",
                            onConfirm: () => updateOrg(selectedOrg.id, { billingStatus: draftBilling }),
                          })
                        }
                        className="h-9 px-3 rounded-full border border-[var(--env-card-border)] text-xs font-medium hover:bg-[var(--env-row-hover)] disabled:opacity-40 cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: selectedOrg.status === "suspended" ? "Unsuspend organisation?" : "Suspend organisation?",
                          message:
                            selectedOrg.status === "suspended"
                              ? `Restore mail access for ${selectedOrg.name}?`
                              : `Suspend ${selectedOrg.name}? Users will not be able to sign in or send mail.`,
                          confirmLabel: selectedOrg.status === "suspended" ? "Unsuspend" : "Suspend",
                          danger: selectedOrg.status !== "suspended",
                          onConfirm: () =>
                            updateOrg(selectedOrg.id, {
                              status: selectedOrg.status === "suspended" ? "active" : "suspended",
                            }),
                        })
                      }
                      className={`h-9 px-3.5 rounded-full text-xs font-medium cursor-pointer ${
                        selectedOrg.status === "suspended"
                          ? "border border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
                          : "bg-[var(--env-danger-solid)] text-white hover:bg-[var(--env-danger-solid-hover)]"
                      }`}
                    >
                      {selectedOrg.status === "suspended" ? "Unsuspend" : "Suspend"}
                    </button>
                    <a
                      href="https://www.creem.io/dashboard"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3.5 rounded-full border border-[var(--env-card-border)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)]"
                    >
                      Open billing in Creem
                      <ExternalLink className="w-3.5 h-3.5 text-[var(--env-muted)]" />
                    </a>
                  </div>
                </div>
              )}

              <OrgNotesSection key={`notes-${selectedOrg.id}`} orgId={selectedOrg.id} />

              {me?.staffRole === "owner" && (
                <OrgDeleteSection
                  key={selectedOrg.id}
                  orgId={selectedOrg.id}
                  orgName={selectedOrg.name}
                  onChanged={() => void load()}
                />
              )}

              {auditAllowed && (
                <div className="pt-5 border-t border-[var(--env-card-border)] space-y-2.5">
                  <h3 className="text-[14px] font-semibold">Recent activity</h3>
                  {orgAuditEntries.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--env-muted)]">No activity yet</p>
                  ) : (
                    <ul className="divide-y divide-[var(--env-card-border)]">
                      {orgAuditEntries.map((e, i) => (
                        <li key={i} className="py-2">
                          <div className="font-medium">{formatActionLabel(e.action)}</div>
                          <div className="text-[12px] text-[var(--env-muted)]">
                            {e.actor_email} · {formatTimestamp(e.created_at)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Confirm Dialog */}
      {confirmState && (
        <div className="zinq-modal fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="w-full max-w-sm rounded-2xl border p-5 shadow-[var(--sl-shadow-float)] space-y-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
          >
            <div>
              <h2 id="confirm-dialog-title" className="text-[15px] font-semibold">
                {confirmState.title}
              </h2>
              <p className="mt-1.5 text-[13px] text-[var(--env-muted)] leading-relaxed">
                {confirmState.message}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmState(null)}
                className="h-9 px-3.5 rounded-full border border-[var(--env-card-border)] text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmState.onConfirm();
                    setConfirmState(null);
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className={`h-9 px-3.5 rounded-full text-xs font-medium cursor-pointer ${
                  confirmState.danger
                    ? "bg-[var(--env-danger-solid)] text-white hover:bg-[var(--env-danger-solid-hover)]"
                    : "sl-btn-primary"
                }`}
              >
                {confirmBusy ? "Saving..." : confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
