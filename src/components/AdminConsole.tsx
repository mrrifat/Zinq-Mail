"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ZinqSelect } from "./ZinqSelect";
import {
  Users,
  Globe,
  GitBranch,
  Settings,
  Plus,
  Trash2,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Upload,
  ArrowUpRight,
  CloudDownload,
  ShieldCheck,
  CreditCard,
  LayoutDashboard,
  Search,
  X,
  CheckCircle2,
  Circle,
  AlertTriangle,
  HardDrive,
  Inbox,
  Mail,
  ChevronRight,
  Clock,
  Send,
  Forward,
  UsersRound,
  Activity,
  Pencil,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { DnsSetupCard } from "./DnsSetupCard";
import { MigrationPanel } from "./MigrationPanel";
import { EnterprisePanel } from "./EnterprisePanel";
import { OrgSecurityPanel } from "./OrgSecurityPanel";
import { BillingPanel } from "./BillingPanel";
import { DeliverabilityPanel } from "./DeliverabilityPanel";
import { LogsTracePanel } from "./LogsTracePanel";

interface OrgInfo {
  id: string;
  name: string;
  slug: string;
  default_quota_bytes: number;
  created_at?: string;
}

interface MemberRow {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  storage_quota_bytes: number;
  storage_used_bytes: number;
  totp_enabled?: number;
  forward_to?: string;
  last_seen_at?: string | null;
  created_at?: string;
}

interface UserSessionRow {
  id: string;
  user_agent: string;
  ip: string;
  created_at: string;
  last_seen_at: string;
}

interface UserDetailData {
  user: MemberRow;
  sessions: UserSessionRow[];
  aliases: Array<{ id: string; address: string; type: string }>;
}

interface DomainRow extends DomainSummary {
  verified: boolean;
  catch_all_user_id: string | null;
}

interface SharedInboxSettingsState {
  autoReplyEnabled: boolean;
  autoReplySubject: string;
  autoReplyBody: string;
  signature: string;
  defaultAssigneeUserId: string;
}

interface AliasRow {
  id: string;
  domain_id: string;
  address: string;
  type: "alias" | "group" | "shared";
  targets: string[];
  memberRoles?: Record<string, "manager" | "member" | "readonly">;
  settings?: SharedInboxSettingsState;
  groupSettings?: { postPermission: "anyone" | "org_only" };
  stats?: { memberCount: number; openCount: number; unassignedCount: number };
}

interface Usage {
  plan: { name: string; yearlyPriceUsd: number };
  mailboxCount: number;
  maxMailboxes: number;
  mailboxUsagePct: number;
  nearBandLimit: boolean;
  pooledUsedBytes: number;
  pooledQuotaBytes: number;
  domainCount?: number;
  maxDomains?: number;
  billingStatus: string;
  trialEndsAt?: string | null;
}

type Tab = "overview" | "users" | "domains" | "aliases" | "import" | "deliverability" | "logs" | "billing" | "enterprise" | "org";

const DEFAULT_ORG_NAME = "Primary Organisation";

function relDate(iso: string): string {
  const ts = new Date(iso.endsWith("Z") ? iso : `${iso.replace(" ", "T")}Z`).getTime();
  if (Number.isNaN(ts)) return iso;
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(gb < 10 ? 1 : 0)} GB`;
}

function pct(used: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.round((used / total) * 100));
}

function initials(name: string, email: string): string {
  const src = (name || email.split("@")[0] || "?").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  const two = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : src.slice(0, 2);
  return two.toUpperCase();
}

function daysUntil(dateText?: string | null): number | null {
  if (!dateText) return null;
  const t = new Date(dateText.includes("T") ? dateText : dateText.replace(" ", "T") + "Z").getTime();
  if (Number.isNaN(t)) return null;
  return Math.ceil((t - Date.now()) / 86_400_000);
}

/* ---------- small building blocks ---------- */

const card = "rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] shadow-2xs";
const inputCls =
  "w-full h-10 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] text-[13px] text-[#11151B] dark:text-[#EEF1EA] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70 focus:border-transparent transition";
const labelCls = "block text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--env-muted)] mb-1.5";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl btn-zinq-primary text-[13px] font-semibold transition cursor-pointer disabled:opacity-50";
const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] hover:bg-[var(--env-row-hover)] text-[13px] font-semibold transition cursor-pointer zinq-press";
const iconBtn =
  "h-8 w-8 inline-grid place-items-center rounded-lg text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-[#11151B] dark:hover:text-[#EEF1EA] transition cursor-pointer zinq-press";

function Meter({ value, tone = "copper" }: { value: number; tone?: "copper" | "warning" | "danger" }) {
  const color = tone === "danger" ? "bg-[#C0262D]" : tone === "warning" ? "bg-[#A15C07]" : "bg-[#E8693A]";
  return (
    <div className="h-1.5 w-full rounded-full bg-[#EEF0E9] dark:bg-[#262E38] overflow-hidden">
      <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${Math.max(value, value > 0 ? 2 : 0)}%` }} />
    </div>
  );
}

function StatusPill({ tone, children }: { tone: "success" | "warning" | "danger" | "neutral" | "info"; children: React.ReactNode }) {
  const map = {
    success: "bg-[#1E7F4A]/10 text-[#1E7F4A] dark:text-[#4ACB86]",
    warning: "bg-[#A15C07]/10 text-[#A15C07] dark:text-[#E9A23B]",
    danger: "bg-[#C0262D]/10 text-[#C0262D] dark:text-[#F0676D]",
    info: "bg-[#2563C9]/10 text-[#2563C9] dark:text-[#7AA7F0]",
    neutral: "bg-[#EEF0E9] dark:bg-[#1B222B] text-[#5A6370] dark:text-[#9AA3AE]",
  } as const;
  const dot = {
    success: "bg-[#1E7F4A] dark:bg-[#4ACB86]",
    warning: "bg-[#A15C07] dark:bg-[#E9A23B]",
    danger: "bg-[#C0262D] dark:bg-[#F0676D]",
    info: "bg-[#2563C9] dark:bg-[#7AA7F0]",
    neutral: "bg-[#9AA3AE]",
  } as const;
  return (
    <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11.5px] font-medium whitespace-nowrap ${map[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot[tone]}`} />
      {children}
    </span>
  );
}

function Avatar({ name, email, size = 32 }: { name: string; email: string; size?: number }) {
  // Stable warm tint per person, from the brand's copper/zinc family.
  const tints = ["#FBE0D3", "#E6E9E1", "#F6C2A8", "#DCE3EA", "#EDE3D6"];
  let h = 0;
  for (const c of email) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span
      className="shrink-0 inline-grid place-items-center rounded-full text-[#11151B] font-semibold"
      style={{ width: size, height: size, background: tints[h % tints.length], fontSize: size * 0.36 }}
    >
      {initials(name, email)}
    </span>
  );
}

function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-[family-name:var(--font-display)] text-[26px] leading-[32px] font-semibold tracking-[-0.02em]">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-[13.5px] text-[#5A6370] dark:text-[#9AA3AE] max-w-2xl">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function EmptyState({ icon: Icon, title, text, action }: { icon: React.ElementType; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="px-6 py-12 flex flex-col items-center text-center">
      <span className="h-11 w-11 rounded-xl bg-[#FDF1EB] dark:bg-[#E8693A]/10 grid place-items-center mb-3">
        <Icon className="h-5 w-5 text-[#B4481C] dark:text-[#E8693A]" strokeWidth={1.75} />
      </span>
      <div className="text-[14px] font-semibold">{title}</div>
      <p className="mt-1 text-[13px] text-[#5A6370] dark:text-[#9AA3AE] max-w-sm">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------- console ---------- */

export function AdminConsole() {
  const [tab, setTab] = useState<Tab>(() =>
    typeof window !== "undefined" && window.location.search.includes("billing=") ? "billing" : "overview"
  );
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [edition, setEdition] = useState<string>("community");
  const [actorId, setActorId] = useState<string>("");
  const [actorRole, setActorRole] = useState<string>("admin");
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [billing, setBilling] = useState<{ state: string; trialDaysLeft: number | null; message: string | null } | null>(null);
  const [totalStorage, setTotalStorage] = useState(0);
  const [users, setUsers] = useState<MemberRow[]>([]);
  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [aliases, setAliases] = useState<AliasRow[]>([]);
  const [importJobs, setImportJobs] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Mailboxes
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended">("all");
  const [panel, setPanel] = useState<"" | "new" | "csv">("");
  const [newName, setNewName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newDomainId, setNewDomainId] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"member" | "admin" | "owner">("member");
  const [csvText, setCsvText] = useState("name,username,password,role\n");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkQuotaGb, setBulkQuotaGb] = useState("5");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<UserDetailData | null>(null);
  const [detailName, setDetailName] = useState("");
  const [detailQuotaGb, setDetailQuotaGb] = useState("5");
  const [detailForwardTo, setDetailForwardTo] = useState("");
  const [detailSaving, setDetailSaving] = useState(false);

  // Aliases
  const [showAliasForm, setShowAliasForm] = useState(false);
  const [aliasLocal, setAliasLocal] = useState("");
  const [aliasDomainId, setAliasDomainId] = useState("");
  const [aliasType, setAliasType] = useState<"alias" | "group" | "shared">("shared");
  const [aliasTargets, setAliasTargets] = useState("");
  const [editingAliasId, setEditingAliasId] = useState<string | null>(null);
  const [editAliasTargets, setEditAliasTargets] = useState("");
  const [editMemberRoles, setEditMemberRoles] = useState<
    Record<string, "manager" | "member" | "readonly">
  >({});
  const [editSharedSettings, setEditSharedSettings] =
    useState<SharedInboxSettingsState>({
      autoReplyEnabled: false,
      autoReplySubject: "",
      autoReplyBody: "",
      signature: "",
      defaultAssigneeUserId: "",
    });
  const [editGroupPermission, setEditGroupPermission] = useState<"anyone" | "org_only">("anyone");
  const [savingAlias, setSavingAlias] = useState(false);

  // Settings
  const [orgName, setOrgName] = useState("");
  const [defaultQuotaMb, setDefaultQuotaMb] = useState(5120);
  const [applyQuotaToAll, setApplyQuotaToAll] = useState(true);
  const [policyDisclaimer, setPolicyDisclaimer] = useState("");
  const [policyBlockedExts, setPolicyBlockedExts] = useState("");
  const [policyAutoBcc, setPolicyAutoBcc] = useState("");
  const [policyMaxAttMb, setPolicyMaxAttMb] = useState(0);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [orgLogoUrl, setOrgLogoUrl] = useState("");
  const [bimiSvg, setBimiSvg] = useState("");
  const [savingBranding, setSavingBranding] = useState(false);

  // Domains
  const [newDomainName, setNewDomainName] = useState("");
  const [openDomainId, setOpenDomainId] = useState("");
  const [verifyingId, setVerifyingId] = useState("");
  const [verifyResults, setVerifyResults] = useState<
    Record<string, { verified: boolean; checks?: Record<"mx" | "spf" | "dkim" | "dmarc", { ok: boolean; records: string[]; error?: string }> }>
  >({});

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function loadAll() {
    setError("");
    try {
      const [orgRes, usersRes, domRes, aliasRes, jobsRes, meRes, policyRes, brandRes] = await Promise.all([
        fetch("/api/admin/org"),
        fetch("/api/admin/users"),
        fetch("/api/domains"),
        fetch("/api/admin/aliases"),
        fetch("/api/admin/migrations").catch(() => null),
        fetch("/api/auth/me").catch(() => null),
        fetch("/api/admin/org-mail-policy").catch(() => null),
        fetch("/api/admin/branding").catch(() => null),
      ]);
      if (orgRes.status === 401) {
        setError("Please sign in to open the Admin Console.");
        return;
      }
      if (orgRes.status === 403) {
        setError("Only organisation owners and admins can open the Admin Console.");
        return;
      }
      const [orgData, usersData, domData, aliasData] = await Promise.all([
        orgRes.json(),
        usersRes.json(),
        domRes.json(),
        aliasRes.json(),
      ]);
      const jobsData = jobsRes && jobsRes.ok ? await jobsRes.json().catch(() => ({})) : {};
      const meData = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
      const policyData = policyRes && policyRes.ok ? await policyRes.json().catch(() => null) : null;
      const brandData = brandRes && brandRes.ok ? await brandRes.json().catch(() => null) : null;
      if (brandData) {
        setOrgLogoUrl(brandData.logoDataUrl || "");
        setBimiSvg(brandData.bimiSvg || "");
      }
      if (policyData?.policy) {
        setPolicyDisclaimer(policyData.policy.outboundDisclaimer || "");
        setPolicyBlockedExts((policyData.policy.blockedExtensions || []).join(", "));
        setPolicyAutoBcc(policyData.policy.autoBccCompliance || "");
        setPolicyMaxAttMb(Number(policyData.policy.maxAttachmentMb || 0));
      }
      if (meData?.user) {
        setActorId(meData.user.id || "");
        setActorRole(meData.user.role || "admin");
        setIsPlatformAdmin(meData.isPlatformAdmin === true);
      }

      setOrg(orgData.org || null);
      setTotalStorage(Number(orgData.stats?.totalStorageBytes) || 0);
      if (orgData.edition) setEdition(orgData.edition);
      setUsage(orgData.usage || null);
      setBilling(orgData.billing || null);
      if (orgData.org) {
        setOrgName(orgData.org.name);
        setDefaultQuotaMb(Math.round((orgData.org.default_quota_bytes || 5368709120) / (1024 * 1024)));
      }
      setUsers(usersData.users || []);
      const doms: DomainRow[] = domData.domains || [];
      setDomains(doms);
      if (doms[0]) {
        setNewDomainId((p) => p || doms[0].id);
        setAliasDomainId((p) => p || doms[0].id);
        setOpenDomainId((p) => p || (doms.find((d) => !d.verified) || doms[0]).id);
      }
      setAliases(aliasData.aliases || []);
      setImportJobs(Array.isArray(jobsData.jobs) ? jobsData.jobs.length : 0);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    applyZinqTheme(resolveActiveTheme());
    const t = setTimeout(() => void loadAll(), 0);
    return () => clearTimeout(t);
  }, []);

  /* ---------- actions ---------- */

  async function handleVerifyDomain(id: string) {
    setVerifyingId(id);
    try {
      const res = await fetch(`/api/domains/${id}/verify`, { method: "POST" });
      const data = await res.json();
      setVerifyResults((prev) => ({ ...prev, [id]: data }));
      await loadAll();
    } finally {
      setVerifyingId("");
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName, username: newUsername, domainId: newDomainId || domains[0]?.id, password: newPassword, role: newRole }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not create the mailbox");
    setNewName("");
    setNewUsername("");
    setNewPassword("");
    setPanel("");
    notify(`Created ${data.user.email}`);
    void loadAll();
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/users/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domainId: newDomainId || domains[0]?.id, csv: csvText }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Import failed");
    notify(`Created ${data.created?.length || 0} mailboxes, skipped ${data.skipped?.length || 0}`);
    setPanel("");
    void loadAll();
  }

  async function handleChangeRole(u: MemberRow, role: "owner" | "admin" | "member") {
    if (role === u.role) return;
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not update role");
    notify(`Updated ${u.email} to ${role}`);
    void loadAll();
  }

  async function toggleSuspend(u: MemberRow) {
    const next = u.status === "suspended" ? "active" : "suspended";
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not change the status");
    notify(next === "suspended" ? `${u.email} is suspended` : `${u.email} is active again`);
    void loadAll();
  }

  async function handleResetPassword(u: MemberRow) {
    const pwd = window.prompt(`New password for ${u.email} (at least 8 characters):`);
    if (!pwd) return;
    const res = await fetch(`/api/admin/users/${u.id}/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: pwd }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not reset the password");
    notify(`Password changed for ${u.email}`);
  }

  function toggleSelectUser(id: string) {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAllUsers(visibleIds: string[]) {
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedUserIds.includes(id));
    setSelectedUserIds(allSelected ? [] : visibleIds);
  }

  async function handleBulkAction(
    action: "suspend" | "activate" | "set_quota" | "revoke_sessions"
  ) {
    if (selectedUserIds.length === 0) return;
    const quotaMb =
      action === "set_quota" ? Math.round(Number(bulkQuotaGb) * 1024) : undefined;
    if (action === "set_quota" && (!quotaMb || quotaMb < 50)) {
      return notify("Enter a valid storage size in GB");
    }
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/users/bulk", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: selectedUserIds, action, quotaMb }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return notify(data.error || "Bulk action failed");
      const updatedCount = data.updated?.length || 0;
      const skippedCount = data.skipped?.length || 0;
      notify(
        skippedCount > 0
          ? `Updated ${updatedCount} mailbox(es), skipped ${skippedCount}`
          : `Updated ${updatedCount} mailbox(es)`
      );
      setSelectedUserIds([]);
      void loadAll();
    } finally {
      setBulkBusy(false);
    }
  }

  async function openUserDetail(u: MemberRow) {
    setDetailUserId(u.id);
    setDetailName(u.name);
    setDetailQuotaGb(
      String(Math.max(1, Math.round(Number(u.storage_quota_bytes) / 1024 ** 3)))
    );
    setDetailForwardTo(u.forward_to || "");
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`);
      if (res.ok) {
        const data = (await res.json()) as UserDetailData;
        setDetailData(data);
        setDetailName(data.user.name);
        setDetailQuotaGb(
          String(
            Math.max(1, Math.round(Number(data.user.storage_quota_bytes) / 1024 ** 3))
          )
        );
        setDetailForwardTo(data.user.forward_to || "");
      }
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSaveUserDetail(e: React.FormEvent) {
    e.preventDefault();
    if (!detailUserId) return;
    const quotaMb = Math.round(Number(detailQuotaGb) * 1024);
    if (!quotaMb || quotaMb < 50) return notify("Enter a valid storage size in GB");
    setDetailSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${detailUserId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: detailName.trim(),
          quotaMb,
          forwardTo: detailForwardTo.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return notify(data.error || "Could not update mailbox");
      notify("Mailbox updated");
      void loadAll();
      if (detailData) {
        void openUserDetail(detailData.user);
      }
    } finally {
      setDetailSaving(false);
    }
  }

  async function handleResetTotp(u: MemberRow) {
    if (!window.confirm(`Disable 2FA for ${u.email}? They will need to set it up again.`)) return;
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resetTotp: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not reset 2FA");
    notify(`2FA reset for ${u.email}`);
    void loadAll();
    void openUserDetail(u);
  }

  async function handleRevokeUserSessions(u: MemberRow) {
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revokeSessions: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not sign out devices");
    notify(`Signed out all devices for ${u.email}`);
    void openUserDetail(u);
  }

  async function handleOffboardUser(u: MemberRow) {
    if (!window.confirm(`Offboard ${u.email}? This suspends their mailbox and signs out all devices.`)) return;
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "suspended",
        revokeSessions: true,
        ...(detailForwardTo.trim() ? { forwardTo: detailForwardTo.trim() } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not offboard mailbox");
    notify(`Offboarded ${u.email}`);
    void loadAll();
    void openUserDetail(u);
  }

  async function handleChangeQuota(u: MemberRow) {
    const current = Math.round(Number(u.storage_quota_bytes) / 1024 ** 3);
    const input = window.prompt(`Storage for ${u.email}, in GB:`, String(current || 1));
    if (!input) return;
    const gb = Number(input);
    if (!Number.isFinite(gb) || gb <= 0) return notify("Enter a number of GB, like 20");
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quotaMb: Math.round(gb * 1024) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not change the storage");
    notify(`${u.email} now has ${gb} GB`);
    void loadAll();
  }

  async function handleDeleteUser(u: MemberRow) {
    if (!window.confirm(`Delete ${u.email} and all of its email? This can't be undone.`)) return;
    const res = await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not delete the mailbox");
    notify(`Deleted ${u.email}`);
    void loadAll();
  }

  async function handleCreateAlias(e: React.FormEvent) {
    e.preventDefault();
    const targets = aliasTargets.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    const res = await fetch("/api/admin/aliases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localPart: aliasLocal, domainId: aliasDomainId || domains[0]?.id, type: aliasType, targets }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not create the address");
    setAliasLocal("");
    setAliasTargets("");
    setShowAliasForm(false);
    notify(`Created ${data.alias.address}`);
    void loadAll();
  }

  async function handleDeleteAlias(a: AliasRow) {
    if (!window.confirm(`Remove ${a.address}? Mail sent to it will bounce.`)) return;
    const res = await fetch(`/api/admin/aliases/${a.id}`, { method: "DELETE" });
    if (res.ok) {
      if (editingAliasId === a.id) setEditingAliasId(null);
      notify(`Removed ${a.address}`);
      void loadAll();
    }
  }

  function startEditAlias(a: AliasRow) {
    if (editingAliasId === a.id) {
      setEditingAliasId(null);
      return;
    }
    setEditingAliasId(a.id);
    setEditAliasTargets(a.targets.join(", "));
    const roleMap: Record<string, "manager" | "member" | "readonly"> = {};
    for (const email of a.targets) {
      const u = users.find((x) => x.email.toLowerCase() === email.toLowerCase());
      if (u) {
        roleMap[email.toLowerCase()] = a.memberRoles?.[u.id] || "member";
      }
    }
    setEditMemberRoles(roleMap);
    setEditSharedSettings({
      autoReplyEnabled: Boolean(a.settings?.autoReplyEnabled),
      autoReplySubject: a.settings?.autoReplySubject || "",
      autoReplyBody: a.settings?.autoReplyBody || "",
      signature: a.settings?.signature || "",
      defaultAssigneeUserId: a.settings?.defaultAssigneeUserId || "",
    });
    setEditGroupPermission(a.groupSettings?.postPermission || "anyone");
  }

  function toggleEditTarget(email: string) {
    const lower = email.toLowerCase();
    const list = editAliasTargets
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = list.some((s) => s.toLowerCase() === lower);
    const next = exists
      ? list.filter((s) => s.toLowerCase() !== lower)
      : [...list, email];
    setEditAliasTargets(next.join(", "));
    if (!exists) {
      setEditMemberRoles((prev) => ({
        ...prev,
        [lower]: prev[lower] || "member",
      }));
    }
  }

  async function handleUpdateAlias(e: React.FormEvent, a: AliasRow) {
    e.preventDefault();
    const targets = editAliasTargets
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (targets.length === 0) {
      return notify("Add at least one recipient");
    }
    setSavingAlias(true);
    try {
      const payload: Record<string, unknown> = { targets };
      if (a.type === "shared") {
        payload.memberRoles = editMemberRoles;
        payload.settings = editSharedSettings;
      } else if (a.type === "group") {
        payload.groupSettings = { postPermission: editGroupPermission };
      }
      const res = await fetch(`/api/admin/aliases/${a.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return notify(data.error || "Could not update the address");
      setEditingAliasId(null);
      notify(`Updated ${a.address}`);
      void loadAll();
    } finally {
      setSavingAlias(false);
    }
  }

  async function handleDeleteDomain(id: string, name: string) {
    if (!window.confirm(`Remove ${name}? Mail to this domain will stop being accepted.`)) return;
    const res = await fetch(`/api/domains/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not remove the domain");
    notify(`Removed ${name}`);
    void loadAll();
  }

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/domains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newDomainName }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not add the domain");
    setNewDomainName("");
    setOpenDomainId(data.domain.id);
    notify(`Added ${data.domain.name}. Next: add its DNS records.`);
    void loadAll();
  }

  async function handleSetCatchAll(domainId: string, userId: string) {
    const res = await fetch(`/api/domains/${domainId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catchAllUserId: userId || null }),
    });
    if (res.ok) {
      notify(userId ? "Catch-all turned on" : "Catch-all turned off");
      void loadAll();
    }
  }

  async function handleSaveOrg(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/org", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: orgName, defaultQuotaMb, applyToExisting: applyQuotaToAll }),
    });
    if (res.ok) {
      notify(applyQuotaToAll ? "Saved. Every mailbox now has the new storage size." : "Settings saved");
      void loadAll();
    } else {
      notify("Could not save the settings");
    }
  }

  async function handleSaveMailPolicy(e: React.FormEvent) {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const blockedExtensions = policyBlockedExts
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/admin/org-mail-policy", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outboundDisclaimer: policyDisclaimer,
          blockedExtensions,
          autoBccCompliance: policyAutoBcc.trim(),
          maxAttachmentMb: Number(policyMaxAttMb) || 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return notify(data.error || "Could not save mail policies");
      notify("Organisation mail policies saved");
      void loadAll();
    } finally {
      setSavingPolicy(false);
    }
  }

  async function saveBranding(patch: { logoDataUrl?: string; bimiSvg?: string }) {
    setSavingBranding(true);
    try {
      const res = await fetch("/api/admin/branding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return notify(data.error || "Could not update branding");
      setOrgLogoUrl(data.logoDataUrl || "");
      setBimiSvg(data.bimiSvg || "");
      notify("Workspace branding updated");
    } finally {
      setSavingBranding(false);
    }
  }

  function onLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 300 * 1024) {
      return notify("Logo must be under 300 KB");
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void saveBranding({ logoDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  }

  function onBimiFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 64 * 1024) {
      return notify("BIMI SVG must be under 64 KB");
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void saveBranding({ bimiSvg: reader.result });
      }
    };
    reader.readAsText(file);
  }

  /* ---------- derived data ---------- */

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter(
      (u) =>
        (statusFilter === "all" || u.status === statusFilter) &&
        (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    );
  }, [users, query, statusFilter]);

  if (loading) {
    return (
      <div className="min-h-screen flex bg-[#F7F8F4] dark:bg-[#0D1014]">
        <aside className="hidden lg:block w-[260px] bg-[#11151B]" />
        <div className="flex-1 p-8 space-y-4 max-w-6xl">
          <div className="h-8 w-48 rounded-lg bg-[#E3E6DE] dark:bg-[#1B222B] animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-[14px] bg-[#EEF0E9] dark:bg-[#161B21] animate-pulse" />
            ))}
          </div>
          <div className="h-64 rounded-[14px] bg-[#EEF0E9] dark:bg-[#161B21] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F8F4] dark:bg-[#0D1014] p-6 text-center gap-4">
        <ShieldCheck className="h-8 w-8 text-[#5A6370]" strokeWidth={1.75} />
        <p className="text-[14px] font-semibold">{error}</p>
        <Link href="/" className={btnPrimary}>
          Back to mail
        </Link>
      </div>
    );
  }

  const isCloud = edition === "cloud";
  const primaryDomain = domains[0]?.name || "";
  const mailboxCount = usage?.mailboxCount ?? users.length;
  const maxMailboxes = usage?.maxMailboxes ?? 0;
  const pooledQuota = usage?.pooledQuotaBytes || users.reduce((s, u) => s + (Number(u.storage_quota_bytes) || 0), 0);
  const storageUsed = usage?.pooledUsedBytes ?? totalStorage;
  const storagePct = pct(storageUsed, pooledQuota);
  const verifiedDomains = domains.filter((d) => d.verified).length;
  const billingState = billing?.state || usage?.billingStatus || "";
  const trialDays =
    billingState === "trialing" ? billing?.trialDaysLeft ?? daysUntil(usage?.trialEndsAt) : billingState === "trial_expired" ? 0 : null;
  const billingLabel: Record<string, string> = {
    exempt: "Platform account",
    trialing: "Free trial",
    trial_expired: "Trial ended",
    active: "Active",
    past_due: "Payment failed",
    canceled: "Canceled",
  };
  const billingTone: "success" | "info" | "warning" | "danger" | "neutral" =
    billingState === "active" ? "success" : billingState === "trialing" ? "info" : billingState === "exempt" ? "neutral" : billingState === "past_due" || billingState === "canceled" || billingState === "trial_expired" ? "danger" : "warning";
  const orgDisplayName = org?.name && org.name !== DEFAULT_ORG_NAME ? org.name : primaryDomain || "Your organisation";

  const navGroups: Array<{ label?: string; items: Array<[Tab, string, React.ElementType, string?]> }> = [
    { items: [["overview", "Overview", LayoutDashboard]] },
    {
      label: "People",
      items: [
        ["users", "Mailboxes", Users, String(users.length)],
        ["aliases", "Shared addresses", GitBranch, aliases.length ? String(aliases.length) : undefined],
      ],
    },
    {
      label: "Mail",
      items: [
        ["domains", "Domains", Globe, domains.length - verifiedDomains > 0 ? "!" : String(domains.length)],
        ["import", "Import mail", CloudDownload],
        ...(isCloud ? ([["deliverability", "Deliverability", Activity]] as Array<[Tab, string, React.ElementType]>) : []),
        ["logs", "Logs & trace", Search],
      ],
    },
    {
      label: "Organisation",
      items: [
        ...(isCloud ? ([["billing", "Plan & billing", CreditCard]] as Array<[Tab, string, React.ElementType]>) : []),
        ["enterprise", "Security & compliance", ShieldCheck],
        ["org", "Settings", Settings],
      ],
    },
  ];
  const allItems = navGroups.flatMap((g) => g.items);
  const activeLabel = allItems.find(([k]) => k === tab)?.[1] || "Overview";

  const setupSteps = [
    {
      done: org?.name !== DEFAULT_ORG_NAME,
      title: "Name your organisation",
      text: "Shown to your team and on invoices.",
      go: () => setTab("org"),
    },
    {
      done: domains.length > 0 && verifiedDomains === domains.length,
      title: domains.length ? "Finish DNS for your domains" : "Add your domain",
      text: domains.length
        ? `${verifiedDomains} of ${domains.length} domains are receiving mail.`
        : "Use your own address, like you@yourcompany.com.",
      go: () => setTab("domains"),
    },
    {
      done: users.length > 1,
      title: "Add your team",
      text: "Create a mailbox for each person. No per-seat price.",
      go: () => {
        setTab("users");
        setPanel("new");
      },
    },
    {
      done: aliases.length > 0,
      title: "Create a shared address",
      text: "Like hello@ or support@, delivered to several people.",
      go: () => {
        setTab("aliases");
        setShowAliasForm(true);
      },
    },
    {
      done: importJobs > 0,
      title: "Bring your old email",
      text: "Copy mail from Gmail, Microsoft 365 or any IMAP server.",
      go: () => setTab("import"),
    },
  ];
  const setupDone = setupSteps.filter((s) => s.done).length;

  function sendingPill(d: DomainRow) {
    if (!isCloud) return null;
    const s = d.sendingStatus;
    if (s === "active") return <StatusPill tone="success">Sending ready</StatusPill>;
    if (s === "unverified" || s === "pending") return <StatusPill tone="warning">Sending: waiting for DNS</StatusPill>;
    if (s === "error") return <StatusPill tone="danger">Sending setup failed</StatusPill>;
    return <StatusPill tone="neutral">Sending: setting up</StatusPill>;
  }

  /* ---------- pages ---------- */

  const overview = (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        subtitle={`Everything about ${orgDisplayName}'s email in one place.`}
        action={
          <button type="button" className={btnPrimary} onClick={() => { setTab("users"); setPanel("new"); }}>
            <Plus className="h-4 w-4" /> New mailbox
          </button>
        }
      />

      {(billingState === "past_due" || billingState === "canceled") && billing?.message && (
        <div className={`${card} p-4 flex flex-wrap items-center gap-3 justify-between border-[#C0262D]/30`}>
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-[#C0262D]" strokeWidth={1.75} />
            <div className="text-[13.5px]">{billing.message}</div>
          </div>
          <button type="button" className={btnPrimary} onClick={() => setTab("billing")}>
            Open billing
          </button>
        </div>
      )}

      {trialDays !== null && (
        <div className={`${card} p-4 flex flex-wrap items-center gap-3 justify-between border-[#F6C2A8] dark:border-[#8C3814] bg-[#FDF1EB] dark:bg-[#E8693A]/10`}>
          <div className="flex items-center gap-3">
            <Clock className="h-5 w-5 text-[#B4481C] dark:text-[#E8693A]" strokeWidth={1.75} />
            <div>
              <div className="text-[14px] font-semibold">
                {trialDays > 0 ? `Your free trial ends in ${trialDays} day${trialDays === 1 ? "" : "s"}` : "Your free trial has ended"}
              </div>
              <div className="text-[13px] text-[#5A6370] dark:text-[#9AA3AE]">
                Choose a plan to keep sending and receiving. The price stays the same however many people you add.
              </div>
            </div>
          </div>
          <button type="button" className={btnPrimary} onClick={() => setTab("billing")}>
            Choose a plan
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button type="button" onClick={() => setTab("users")} className={`${card} p-5 text-left flex flex-col hover:border-[#C9CDC2] dark:hover:border-[#3A434F] transition cursor-pointer`}>
          <div className="flex items-center justify-between text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
            Mailboxes <Users className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div className="mt-2 font-[family-name:var(--font-display)] text-[30px] leading-none font-semibold tracking-[-0.02em]">
            {mailboxCount}
            {maxMailboxes > 0 && <span className="text-[15px] text-[#9AA3AE] font-medium"> / {maxMailboxes}</span>}
          </div>
          <div className="mt-3">
            {maxMailboxes > 0 ? (
              <Meter value={pct(mailboxCount, maxMailboxes)} tone={usage?.nearBandLimit ? "warning" : "copper"} />
            ) : (
              <div className="text-[12px] text-[#5A6370] dark:text-[#9AA3AE]">
                {users.filter((u) => u.status === "active").length} active
              </div>
            )}
          </div>
        </button>

        <div className={`${card} p-5 flex flex-col`}>
          <div className="flex items-center justify-between text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
            Storage <HardDrive className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div className="mt-2 font-[family-name:var(--font-display)] text-[30px] leading-none font-semibold tracking-[-0.02em]">
            {formatBytes(storageUsed)}
            {pooledQuota > 0 && <span className="text-[15px] text-[#9AA3AE] font-medium"> / {formatBytes(pooledQuota)}</span>}
          </div>
          <div className="mt-3">
            <Meter value={storagePct} tone={storagePct >= 95 ? "danger" : storagePct >= 85 ? "warning" : "copper"} />
          </div>
        </div>

        <button type="button" onClick={() => setTab("domains")} className={`${card} p-5 text-left flex flex-col hover:border-[#C9CDC2] dark:hover:border-[#3A434F] transition cursor-pointer`}>
          <div className="flex items-center justify-between text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
            Domains <Globe className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div className="mt-2 font-[family-name:var(--font-display)] text-[30px] leading-none font-semibold tracking-[-0.02em]">
            {verifiedDomains}
            <span className="text-[15px] text-[#9AA3AE] font-medium"> / {domains.length} ready</span>
          </div>
          <div className="mt-3 text-[12px]">
            {domains.length === 0 ? (
              <span className="text-[#5A6370] dark:text-[#9AA3AE]">No domain yet</span>
            ) : verifiedDomains === domains.length ? (
              <StatusPill tone="success">All receiving mail</StatusPill>
            ) : (
              <StatusPill tone="warning">{domains.length - verifiedDomains} need DNS</StatusPill>
            )}
          </div>
        </button>

        <button type="button" onClick={() => setTab(isCloud ? "billing" : "org")} className={`${card} p-5 text-left flex flex-col hover:border-[#C9CDC2] dark:hover:border-[#3A434F] transition cursor-pointer`}>
          <div className="flex items-center justify-between text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
            Plan <CreditCard className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div className="mt-2 font-[family-name:var(--font-display)] text-[30px] leading-none font-semibold tracking-[-0.02em]">
            {usage?.plan.name || (isCloud ? "None" : "Self-hosted")}
          </div>
          <div className="mt-3 text-[12px]">
            {usage ? (
              <StatusPill tone={billingTone}>
                {billingState === "trialing" && trialDays !== null
                  ? `Free trial, ${trialDays} day${trialDays === 1 ? "" : "s"} left`
                  : billingLabel[billingState] || billingState.replace(/_/g, " ")}
              </StatusPill>
            ) : (
              <span className="text-[#5A6370] dark:text-[#9AA3AE]">Free, you run it</span>
            )}
          </div>
        </button>
      </div>

      <div className="grid lg:grid-cols-5 gap-4">
        <div className={`${card} lg:col-span-3`}>
          <div className="px-5 pt-5 pb-3 flex items-center justify-between">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-[17px] font-semibold">Domain health</h2>
              <p className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">Live from the last DNS check.</p>
            </div>
            <button type="button" className={btnSecondary} onClick={() => setTab("domains")}>
              Manage
            </button>
          </div>
          {domains.length === 0 ? (
            <EmptyState
              icon={Globe}
              title="No domain yet"
              text="Add the domain you want your email on, then we walk you through the DNS records."
              action={<button type="button" className={btnPrimary} onClick={() => setTab("domains")}><Plus className="h-4 w-4" />Add domain</button>}
            />
          ) : (
            <ul className="divide-y divide-[#EEF0E9] dark:divide-[#262E38]">
              {domains.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => { setOpenDomainId(d.id); setTab("domains"); }}
                    className="w-full px-5 py-3.5 flex flex-wrap items-center gap-3 text-left hover:bg-[#F7F8F4] dark:hover:bg-[#1B222B] transition cursor-pointer"
                  >
                    <Globe className="h-4 w-4 text-[#9AA3AE]" strokeWidth={1.75} />
                    <span className="font-mono text-[13px] flex-1 min-w-[120px] truncate">{d.name}</span>
                    {d.verified ? <StatusPill tone="success">Receiving</StatusPill> : <StatusPill tone="warning">DNS needed</StatusPill>}
                    {sendingPill(d)}
                    <ChevronRight className="h-4 w-4 text-[#9AA3AE]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={`${card} lg:col-span-2 p-5`}>
          <div className="flex items-center justify-between">
            <h2 className="font-[family-name:var(--font-display)] text-[17px] font-semibold">Setup</h2>
            <span className="text-[12px] font-medium text-[#5A6370] dark:text-[#9AA3AE]">
              {setupDone} of {setupSteps.length} done
            </span>
          </div>
          <div className="mt-3">
            <Meter value={pct(setupDone, setupSteps.length)} />
          </div>
          <ul className="mt-4 space-y-1">
            {setupSteps.map((s) => (
              <li key={s.title}>
                <button
                  type="button"
                  onClick={s.go}
                  className="w-full flex items-start gap-3 p-2 -mx-2 rounded-lg text-left hover:bg-[#F7F8F4] dark:hover:bg-[#1B222B] transition cursor-pointer"
                >
                  {s.done ? (
                    <CheckCircle2 className="h-[18px] w-[18px] mt-0.5 shrink-0 text-[#1E7F4A] dark:text-[#4ACB86]" strokeWidth={1.75} />
                  ) : (
                    <Circle className="h-[18px] w-[18px] mt-0.5 shrink-0 text-[#C9CDC2] dark:text-[#3A434F]" strokeWidth={1.75} />
                  )}
                  <span className="min-w-0">
                    <span className={`block text-[13.5px] font-medium ${s.done ? "text-[#5A6370] dark:text-[#9AA3AE] line-through decoration-[#C9CDC2]" : ""}`}>
                      {s.title}
                    </span>
                    {!s.done && <span className="block text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">{s.text}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className={card}>
        <div className="px-5 pt-5 pb-3 flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-display)] text-[17px] font-semibold">Largest mailboxes</h2>
          <button type="button" className="text-[13px] font-semibold text-[#B4481C] dark:text-[#E8693A] hover:underline cursor-pointer" onClick={() => setTab("users")}>
            All {users.length} mailboxes
          </button>
        </div>
        <ul className="divide-y divide-[#EEF0E9] dark:divide-[#262E38]">
          {[...users]
            .sort((a, b) => (Number(b.storage_used_bytes) || 0) - (Number(a.storage_used_bytes) || 0))
            .slice(0, 5)
            .map((u) => (
              <li key={u.id} className="px-5 py-3 flex items-center gap-3">
                <Avatar name={u.name} email={u.email} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium truncate">{u.name}</div>
                  <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE] truncate">{u.email}</div>
                </div>
                <div className="w-40 hidden sm:block">
                  <div className="flex justify-between text-[11.5px] text-[#5A6370] dark:text-[#9AA3AE] mb-1">
                    <span>{formatBytes(u.storage_used_bytes)}</span>
                    <span>{formatBytes(u.storage_quota_bytes)}</span>
                  </div>
                  <Meter value={pct(u.storage_used_bytes, u.storage_quota_bytes)} />
                </div>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );

  const mailboxes = (
    <div className="space-y-5">
      <PageHeader
        title="Mailboxes"
        subtitle={
          maxMailboxes > 0
            ? `${mailboxCount} of ${maxMailboxes} mailboxes on your ${usage?.plan.name} plan. Same price for every one of them.`
            : `${users.length} mailboxes. Add as many as you need.`
        }
        action={
          <div className="flex gap-2">
            <button type="button" className={btnSecondary} onClick={() => setPanel(panel === "csv" ? "" : "csv")}>
              <Upload className="h-4 w-4" /> Import CSV
            </button>
            <button type="button" className={btnPrimary} onClick={() => setPanel(panel === "new" ? "" : "new")}>
              <Plus className="h-4 w-4" /> New mailbox
            </button>
          </div>
        }
      />

      {usage?.nearBandLimit && (
        <div className={`${card} p-4 flex items-center gap-3 text-[13px]`}>
          <AlertTriangle className="h-4 w-4 text-[#A15C07]" />
          You have used {usage.mailboxUsagePct}% of the mailboxes on your plan.
          <button type="button" className="ml-auto font-semibold text-[#B4481C] dark:text-[#E8693A] hover:underline cursor-pointer" onClick={() => setTab("billing")}>
            See bigger plans
          </button>
        </div>
      )}

      {panel === "new" && (
        <form onSubmit={handleCreateUser} className={`${card} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-[family-name:var(--font-display)] text-[17px] font-semibold">New mailbox</h2>
            <button type="button" className={iconBtn} onClick={() => setPanel("")} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className={labelCls}>Full name</label>
              <input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Sarah Khan" className={inputCls} />
            </div>
            <div className="lg:col-span-2">
              <label className={labelCls}>Email address</label>
              <div className="flex">
                <input
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value.toLowerCase())}
                  placeholder="sarah"
                  className={`${inputCls} rounded-r-none`}
                />
                <ZinqSelect
                  aria-label="Domain"
                  size="sm"
                  align="right"
                  className="min-w-[140px]"
                  value={newDomainId}
                  onChange={setNewDomainId}
                  options={domains.map((d) => ({
                    value: d.id,
                    label: `@${d.name}`,
                  }))}
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Role</label>
              <ZinqSelect
                aria-label="Role"
                size="sm"
                value={newRole}
                onChange={(v) => setNewRole(v as "member" | "admin" | "owner")}
                options={[
                  { value: "member", label: "Member: uses email" },
                  { value: "admin", label: "Admin: manages people" },
                  { value: "owner", label: "Owner: full control" },
                ]}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>First password</label>
              <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="At least 8 characters" className={inputCls} />
            </div>
            <div className="sm:col-span-2 flex items-end justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={() => setPanel("")}>
                Cancel
              </button>
              <button type="submit" className={btnPrimary}>
                Create mailbox
              </button>
            </div>
          </div>
        </form>
      )}

      {panel === "csv" && (
        <form onSubmit={handleBulkImport} className={`${card} p-5 space-y-3`}>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-[17px] font-semibold">Create many mailboxes at once</h2>
              <p className="text-[13px] text-[#5A6370] dark:text-[#9AA3AE]">
                One person per line: name, username, password, role. They go on the domain you pick.
              </p>
            </div>
            <button type="button" className={iconBtn} onClick={() => setPanel("")} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          <ZinqSelect
            aria-label="Domain for bulk import"
            size="sm"
            className="max-w-xs"
            value={newDomainId}
            onChange={setNewDomainId}
            options={domains.map((d) => ({
              value: d.id,
              label: `@${d.name}`,
            }))}
          />
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={"name,username,password,role\nSarah Khan,sarah,a-long-password,member"}
            className={`${inputCls} h-auto py-2.5 font-mono text-[12.5px]`}
          />
          <div className="flex justify-end">
            <button type="submit" className={btnPrimary}>
              Create mailboxes
            </button>
          </div>
        </form>
      )}

      <div className={card}>
        {(() => {
          const owners = users.filter((u) => u.role === "owner").length;
          const admins = users.filter((u) => u.role === "admin").length;
          const members = users.filter((u) => u.role !== "owner" && u.role !== "admin").length;
          return (
            <div className="px-4 py-2.5 border-b border-[var(--env-card-border)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-[var(--env-muted)] uppercase tracking-[0.06em] text-[11px]">
                Roles distribution
              </span>
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#E8693A]" />
                  <strong>{owners}</strong> Owner{owners === 1 ? "" : "s"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#2563C9]" />
                  <strong>{admins}</strong> Admin{admins === 1 ? "" : "s"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#9AA3AE]" />
                  <strong>{members}</strong> Member{members === 1 ? "" : "s"}
                </span>
              </div>
            </div>
          );
        })()}
        <div className="p-3 flex flex-wrap items-center gap-2 border-b border-[#EEF0E9] dark:border-[#262E38]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9AA3AE]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or address" className={`${inputCls} pl-9 h-9`} />
          </div>
          <div className="inline-flex p-0.5 rounded-[10px] bg-[#F1F2EC] dark:bg-[#0D1014] text-[12.5px]">
            {(["all", "active", "suspended"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`h-8 px-3 rounded-lg capitalize font-medium transition cursor-pointer ${
                  statusFilter === f ? "bg-white dark:bg-[#1B222B] shadow-sm" : "text-[#5A6370] dark:text-[#9AA3AE]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        {selectedUserIds.length > 0 && (
          <div className="px-4 py-2.5 bg-[#FDF1EB] dark:bg-[#E8693A]/10 border-b border-[#E8693A]/30 flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="font-semibold text-[#B4481C] dark:text-[#E8693A] mr-1">
              {selectedUserIds.length} selected
            </span>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("suspend")}
              className={btnSecondary}
            >
              Suspend
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("activate")}
              className={btnSecondary}
            >
              Activate
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("revoke_sessions")}
              className={btnSecondary}
            >
              Sign out devices
            </button>
            <div className="inline-flex items-center gap-1.5 ml-1">
              <input
                type="number"
                min={1}
                max={1000}
                value={bulkQuotaGb}
                onChange={(e) => setBulkQuotaGb(e.target.value)}
                aria-label="Bulk storage GB"
                className={`${inputCls} !h-8 !w-16 text-center`}
              />
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkAction("set_quota")}
                className={btnSecondary}
              >
                Set GB
              </button>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUserIds([])}
              className="ml-auto text-[12px] text-[#5A6370] dark:text-[#9AA3AE] hover:underline cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
        {filteredUsers.length === 0 ? (
          <EmptyState icon={Inbox} title="No mailboxes match" text="Try another name, or clear the filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-[11px] uppercase tracking-[0.06em] text-[#5A6370] dark:text-[#9AA3AE]">
                <tr>
                  <th className="pl-4 pr-1 py-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all mailboxes"
                      checked={
                        filteredUsers.length > 0 &&
                        filteredUsers.every((u) => selectedUserIds.includes(u.id))
                      }
                      onChange={() => toggleSelectAllUsers(filteredUsers.map((u) => u.id))}
                      className="rounded border-[#C9CDC2] text-[#E8693A] focus:ring-[#E8693A]"
                    />
                  </th>
                  <th className="px-4 py-3 font-semibold">Person</th>
                  <th className="px-3 py-3 font-semibold">Role</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold">2FA</th>
                  <th className="px-3 py-3 font-semibold w-44">Storage</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0E9] dark:divide-[#262E38]">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="group hover:bg-[#FAFAF7] dark:hover:bg-[#1B222B]/60">
                    <td className="pl-4 pr-1 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${u.email}`}
                        checked={selectedUserIds.includes(u.id)}
                        onChange={() => toggleSelectUser(u.id)}
                        className="rounded border-[#C9CDC2] text-[#E8693A] focus:ring-[#E8693A]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void openUserDetail(u)}
                        className="flex items-center gap-3 text-left cursor-pointer group/person"
                      >
                        <Avatar name={u.name} email={u.email} />
                        <div className="min-w-0">
                          <div className="font-medium truncate group-hover/person:text-[#B4481C] dark:group-hover/person:text-[#E8693A] transition">
                            {u.name}
                          </div>
                          <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE] truncate">
                            {u.email}
                            {u.last_seen_at ? ` · Active ${relDate(u.last_seen_at)}` : ""}
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      {edition !== "free" &&
                      (actorRole === "owner" || (actorRole === "admin" && u.role === "member")) ? (
                        <ZinqSelect
                          aria-label={`Role for ${u.email}`}
                          size="xs"
                          className="w-28"
                          value={u.role}
                          onChange={(v) =>
                            void handleChangeRole(
                              u,
                              v as "owner" | "admin" | "member"
                            )
                          }
                          options={[
                            ...(actorRole === "owner"
                              ? [{ value: "owner", label: "Owner" }]
                              : []),
                            { value: "admin", label: "Admin" },
                            { value: "member", label: "Member" },
                          ]}
                        />
                      ) : (
                        <span className="capitalize text-[var(--env-muted)]">{u.role}</span>
                      )}
                      {u.id === actorId && (
                        <span className="ml-1.5 text-[10.5px] text-[var(--env-muted)]">(you)</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {u.status === "suspended" ? <StatusPill tone="danger">Suspended</StatusPill> : <StatusPill tone="success">Active</StatusPill>}
                    </td>
                    <td className="px-3 py-3">
                      {u.totp_enabled ? (
                        <StatusPill tone="success">On</StatusPill>
                      ) : (
                        <StatusPill tone="neutral">Off</StatusPill>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => handleChangeQuota(u)}
                        title="Change storage"
                        className="text-[12px] text-[#5A6370] dark:text-[#9AA3AE] mb-1 hover:text-[#B4481C] dark:hover:text-[#E8693A] hover:underline cursor-pointer"
                      >
                        {formatBytes(u.storage_used_bytes)} of {formatBytes(u.storage_quota_bytes)}
                      </button>
                      <Meter value={pct(u.storage_used_bytes, u.storage_quota_bytes)} />
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-0.5 opacity-70 group-hover:opacity-100 transition">
                        <button type="button" onClick={() => void openUserDetail(u)} className={iconBtn} title="Manage mailbox">
                          <Settings className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <button type="button" onClick={() => handleChangeQuota(u)} className={iconBtn} title="Change storage">
                          <HardDrive className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <button type="button" onClick={() => handleResetPassword(u)} className={iconBtn} title="Change password">
                          <KeyRound className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <button type="button" onClick={() => toggleSuspend(u)} className={iconBtn} title={u.status === "suspended" ? "Turn back on" : "Suspend"}>
                          {u.status === "suspended" ? <PlayCircle className="h-4 w-4" strokeWidth={1.75} /> : <PauseCircle className="h-4 w-4" strokeWidth={1.75} />}
                        </button>
                        <button type="button" onClick={() => handleDeleteUser(u)} className={`${iconBtn} hover:!text-[#C0262D] hover:!bg-[#C0262D]/10`} title="Delete mailbox">
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detailUserId && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => setDetailUserId(null)}
        >
          <div
            className="w-full max-w-md h-full overflow-y-auto bg-[var(--env-card-bg)] border-l border-[var(--env-card-border)] p-6 space-y-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {detailData?.user && (
                  <Avatar name={detailData.user.name} email={detailData.user.email} />
                )}
                <div className="min-w-0">
                  <h2 className="font-[family-name:var(--font-display)] text-[18px] font-semibold truncate">
                    {detailData?.user?.name || "Mailbox details"}
                  </h2>
                  <p className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE] truncate">
                    {detailData?.user?.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className={iconBtn}
                onClick={() => setDetailUserId(null)}
                aria-label="Close drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading && !detailData ? (
              <div className="text-[13px] text-[#5A6370] dark:text-[#9AA3AE]">Loading mailbox details...</div>
            ) : detailData?.user ? (
              <>
                <form onSubmit={handleSaveUserDetail} className="space-y-3 rounded-[14px] border border-[var(--env-card-border)] p-4">
                  <div className="text-[13px] font-semibold">Profile, storage & forwarding</div>
                  <div>
                    <label className={labelCls}>Full name</label>
                    <input
                      required
                      value={detailName}
                      onChange={(e) => setDetailName(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelCls}>Storage quota (GB)</label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={detailQuotaGb}
                        onChange={(e) => setDetailQuotaGb(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div className="flex flex-col justify-end text-[12px] text-[#5A6370] dark:text-[#9AA3AE] pb-2">
                      Used: {formatBytes(detailData.user.storage_used_bytes)}
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Auto-forward incoming mail to</label>
                    <input
                      type="email"
                      value={detailForwardTo}
                      onChange={(e) => setDetailForwardTo(e.target.value)}
                      placeholder="Optional (e.g. colleague@company.com)"
                      className={inputCls}
                    />
                  </div>
                  <div className="flex justify-end pt-1">
                    <button type="submit" disabled={detailSaving} className={btnPrimary}>
                      {detailSaving ? "Saving..." : "Save changes"}
                    </button>
                  </div>
                </form>

                <div className="space-y-3 rounded-[14px] border border-[var(--env-card-border)] p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[13px] font-semibold">Two-factor authentication</div>
                      <div className="text-[12px] text-[#5A6370] dark:text-[#9AA3AE]">
                        {detailData.user.totp_enabled ? "Authenticator app enabled" : "Not configured"}
                      </div>
                    </div>
                    {detailData.user.totp_enabled ? (
                      <button
                        type="button"
                        onClick={() => void handleResetTotp(detailData.user)}
                        className={btnSecondary}
                      >
                        Reset 2FA
                      </button>
                    ) : (
                      <StatusPill tone="neutral">Off</StatusPill>
                    )}
                  </div>
                </div>

                <div className="space-y-3 rounded-[14px] border border-[var(--env-card-border)] p-4">
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-semibold">
                      Active sessions ({detailData.sessions.length})
                    </div>
                    {detailData.sessions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeUserSessions(detailData.user)}
                        className={btnSecondary}
                      >
                        Sign out all
                      </button>
                    )}
                  </div>
                  {detailData.sessions.length === 0 ? (
                    <div className="text-[12px] text-[#5A6370] dark:text-[#9AA3AE]">
                      No active web sessions.
                    </div>
                  ) : (
                    <ul className="space-y-2 max-h-40 overflow-y-auto">
                      {detailData.sessions.map((s) => (
                        <li
                          key={s.id}
                          className="text-[12px] rounded-[10px] bg-[#F7F7F4] dark:bg-[#1B222B] px-3 py-2"
                        >
                          <div className="truncate font-medium">{s.user_agent || "Unknown device"}</div>
                          <div className="text-[#5A6370] dark:text-[#9AA3AE]">
                            {s.ip || "Unknown IP"} · Last active {relDate(s.last_seen_at)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-2 rounded-[14px] border border-[var(--env-card-border)] p-4">
                  <div className="text-[13px] font-semibold">
                    Aliases & shared inboxes ({detailData.aliases.length})
                  </div>
                  {detailData.aliases.length === 0 ? (
                    <div className="text-[12px] text-[#5A6370] dark:text-[#9AA3AE]">
                      Not a member of any aliases or shared inboxes.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {detailData.aliases.map((al) => (
                        <span
                          key={al.id}
                          className="px-2.5 py-1 rounded-full text-[12px] bg-[#F1F2EC] dark:bg-[#1B222B]"
                        >
                          {al.address} ({al.type})
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {detailData.user.id !== actorId && detailData.user.status !== "suspended" && (
                  <div className="rounded-[14px] border border-[#C0262D]/30 bg-[#C0262D]/5 p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[#C0262D]">Offboard mailbox</div>
                      <div className="text-[12px] text-[#5A6370] dark:text-[#9AA3AE]">
                        Suspend login, sign out all devices, and keep forwarding active.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleOffboardUser(detailData.user)}
                      className="h-9 px-3 rounded-[10px] text-[12.5px] font-semibold bg-[#C0262D] text-white hover:opacity-90 shrink-0 cursor-pointer"
                    >
                      Offboard
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );

  const domainsPage = (
    <div className="space-y-5">
      <PageHeader
        title="Domains"
        subtitle="Each domain needs a few DNS records before mail arrives. We check them for you and can add them automatically at most DNS providers."
      />

      <form onSubmit={handleAddDomain} className={`${card} p-4 flex flex-wrap gap-2`}>
        <div className="relative flex-1 min-w-[220px]">
          <Globe className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9AA3AE]" />
          <input
            required
            value={newDomainName}
            onChange={(e) => setNewDomainName(e.target.value.trim().toLowerCase())}
            placeholder="yourcompany.com"
            className={`${inputCls} pl-9`}
          />
        </div>
        <button type="submit" className={btnPrimary}>
          <Plus className="h-4 w-4" /> Add domain
        </button>
      </form>

      {domains.length === 0 ? (
        <div className={card}>
          <EmptyState icon={Globe} title="No domains yet" text="Type the domain you own above. We will show the records to add, or add them for you." />
        </div>
      ) : (
        domains.map((d) => {
          const open = openDomainId === d.id;
          return (
            <div key={d.id} className={card}>
              <button
                type="button"
                onClick={() => setOpenDomainId(open ? "" : d.id)}
                className="w-full px-5 py-4 flex flex-wrap items-center gap-3 text-left cursor-pointer"
              >
                <span className="h-9 w-9 rounded-[10px] bg-[#F1F2EC] dark:bg-[#1B222B] grid place-items-center">
                  <Globe className="h-4 w-4 text-[#5A6370] dark:text-[#9AA3AE]" strokeWidth={1.75} />
                </span>
                <span className="font-mono text-[14px] font-medium flex-1 min-w-[140px]">{d.name}</span>
                {d.verified ? <StatusPill tone="success">Receiving mail</StatusPill> : <StatusPill tone="warning">DNS records needed</StatusPill>}
                {sendingPill(d)}
                <ChevronRight className={`h-4 w-4 text-[#9AA3AE] transition ${open ? "rotate-90" : ""}`} />
              </button>
              {open && (
                <div className="px-5 pb-5 space-y-5 border-t border-[#EEF0E9] dark:border-[#262E38] pt-5">
                  <DnsSetupCard
                    domain={d}
                    verifyResult={verifyResults[d.id]}
                    verifying={verifyingId === d.id}
                    onVerify={() => handleVerifyDomain(d.id)}
                    onVerified={loadAll}
                    hideTitle
                  />
                  <div className="grid sm:grid-cols-2 gap-4 pt-4 border-t border-[#EEF0E9] dark:border-[#262E38]">
                    <div>
                      <label className={labelCls}>Catch-all</label>
                      <ZinqSelect
                        aria-label="Catch-all mailbox"
                        size="sm"
                        value={d.catch_all_user_id || ""}
                        onChange={(v) => handleSetCatchAll(d.id, v)}
                        options={[
                          { value: "", label: "Off: unknown addresses bounce" },
                          ...users.map((u) => ({
                            value: u.id,
                            label: `Deliver unknown addresses to ${u.email}`,
                          })),
                        ]}
                      />
                    </div>
                    <div className="flex items-end justify-end">
                      <button
                        type="button"
                        onClick={() => handleDeleteDomain(d.id, d.name)}
                        className="inline-flex items-center gap-1.5 h-10 px-3 rounded-[10px] text-[13px] font-semibold text-[#C0262D] hover:bg-[#C0262D]/10 transition cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" /> Remove domain
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );

  const aliasTypes = [
    { id: "shared" as const, icon: Inbox, title: "Shared inbox", text: "One inbox the whole team reads, like support@." },
    { id: "group" as const, icon: UsersRound, title: "Group", text: "Each person gets their own copy, like team@." },
    { id: "alias" as const, icon: Forward, title: "Alias", text: "A second address for one person, like sales@ to Sarah." },
  ];

  const aliasesPage = (
    <div className="space-y-5">
      <PageHeader
        title="Shared addresses"
        subtitle="Addresses like hello@ or support@ that deliver to the people you choose. They are free and don't count as mailboxes."
        action={
          <button type="button" className={btnPrimary} onClick={() => setShowAliasForm(!showAliasForm)}>
            <Plus className="h-4 w-4" /> New address
          </button>
        }
      />

      {showAliasForm && (
        <form onSubmit={handleCreateAlias} className={`${card} p-5 space-y-4`}>
          <div className="flex items-center justify-between">
            <h2 className="font-[family-name:var(--font-display)] text-[17px] font-semibold">New shared address</h2>
            <button type="button" className={iconBtn} onClick={() => setShowAliasForm(false)} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            {aliasTypes.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setAliasType(t.id)}
                className={`p-3.5 rounded-[12px] border text-left transition cursor-pointer ${
                  aliasType === t.id
                    ? "border-[#E8693A] bg-[#FDF1EB] dark:bg-[#E8693A]/10"
                    : "border-[#E3E6DE] dark:border-[#262E38] hover:border-[#C9CDC2]"
                }`}
              >
                <t.icon className={`h-4 w-4 ${aliasType === t.id ? "text-[#B4481C] dark:text-[#E8693A]" : "text-[#5A6370]"}`} strokeWidth={1.75} />
                <div className="mt-2 text-[13.5px] font-semibold">{t.title}</div>
                <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">{t.text}</div>
              </button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Address</label>
              <div className="flex">
                <input required value={aliasLocal} onChange={(e) => setAliasLocal(e.target.value.toLowerCase())} placeholder="support" className={`${inputCls} rounded-r-none`} />
                <ZinqSelect
                  aria-label="Alias domain"
                  size="sm"
                  align="right"
                  className="min-w-[140px]"
                  value={aliasDomainId}
                  onChange={setAliasDomainId}
                  options={domains.map((d) => ({
                    value: d.id,
                    label: `@${d.name}`,
                  }))}
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Deliver to</label>
              <input
                required
                list="console-mailboxes"
                value={aliasTargets}
                onChange={(e) => setAliasTargets(e.target.value)}
                placeholder={users.slice(0, 2).map((u) => u.email).join(", ") || "name@yourcompany.com"}
                className={inputCls}
              />
              <datalist id="console-mailboxes">
                {users.map((u) => (
                  <option key={u.id} value={u.email} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={() => setShowAliasForm(false)}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Create address
            </button>
          </div>
        </form>
      )}

      <div className={card}>
        {aliases.length === 0 ? (
          <EmptyState
            icon={GitBranch}
            title="No shared addresses yet"
            text="Most teams start with hello@ and support@."
            action={!showAliasForm && <button type="button" className={btnPrimary} onClick={() => setShowAliasForm(true)}><Plus className="h-4 w-4" />New address</button>}
          />
        ) : (
          <ul className="divide-y divide-[#EEF0E9] dark:divide-[#262E38]">
            {aliases.map((a) => {
              const t = aliasTypes.find((x) => x.id === a.type) || aliasTypes[2];
              const isEditing = editingAliasId === a.id;
              const selectedTargets = new Set(
                editAliasTargets
                  .split(/[,;\s]+/)
                  .map((s) => s.trim().toLowerCase())
                  .filter(Boolean)
              );
              return (
                <li key={a.id} className="group px-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <span className="h-9 w-9 rounded-[10px] bg-[#F1F2EC] dark:bg-[#1B222B] grid place-items-center shrink-0">
                      <t.icon className="h-4 w-4 text-[#5A6370] dark:text-[#9AA3AE]" strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13.5px] font-medium">{a.address}</span>
                        <StatusPill tone="neutral">{t.title}</StatusPill>
                        {a.type === "shared" && a.stats && (
                          <span className="text-[11.5px] text-[#5A6370] dark:text-[#9AA3AE]">
                            {a.stats.openCount} open
                            {a.stats.unassignedCount > 0 ? ` · ${a.stats.unassignedCount} unassigned` : ""}
                          </span>
                        )}
                      </div>
                      <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE] truncate">
                        Delivers to {a.targets.join(", ")}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => startEditAlias(a)}
                      className={iconBtn}
                      title={a.type === "shared" ? "Manage members" : "Edit recipients"}
                      aria-label={a.type === "shared" ? `Manage members for ${a.address}` : `Edit ${a.address}`}
                    >
                      <Pencil className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                    <button type="button" onClick={() => handleDeleteAlias(a)} className={`${iconBtn} hover:!text-[#C0262D] hover:!bg-[#C0262D]/10`} title="Remove">
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </div>

                  {isEditing && (
                    <form onSubmit={(e) => handleUpdateAlias(e, a)} className="mt-3 pl-12 space-y-3">
                      {users.length > 0 && (
                        <div>
                          <div className="text-[12px] font-medium text-[#5A6370] dark:text-[#9AA3AE] mb-1.5">
                            {a.type === "shared" ? "Team members with access" : "Quick-select team members"}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {users.map((u) => {
                              const active = selectedTargets.has(u.email.toLowerCase());
                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  onClick={() => toggleEditTarget(u.email)}
                                  className={`px-2.5 py-1 rounded-full text-[12px] border transition cursor-pointer ${
                                    active
                                      ? "border-[#E8693A] bg-[#FDF1EB] text-[#B4481C] dark:bg-[#E8693A]/15 dark:text-[#E8693A] font-medium"
                                      : "border-[#E3E6DE] dark:border-[#262E38] text-[#5A6370] dark:text-[#9AA3AE] hover:border-[#C9CDC2]"
                                  }`}
                                >
                                  {u.email}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <div>
                        <label className={labelCls}>
                          {a.type === "shared" ? "Members (comma-separated)" : "Deliver to"}
                        </label>
                        <input
                          required
                          list="console-mailboxes"
                          value={editAliasTargets}
                          onChange={(e) => setEditAliasTargets(e.target.value)}
                          placeholder={users.slice(0, 2).map((u) => u.email).join(", ") || "name@yourcompany.com"}
                          className={inputCls}
                        />
                      </div>

                      {a.type === "shared" && (
                        <div className="space-y-4 pt-2 border-t border-[#EEF0E9] dark:border-[#262E38]">
                          {Array.from(selectedTargets).length > 0 && (
                            <div>
                              <div className={labelCls}>Member permissions</div>
                              <div className="space-y-1.5">
                                {Array.from(selectedTargets).map((email) => (
                                  <div
                                    key={email}
                                    className="flex items-center justify-between gap-3 rounded-[10px] bg-[#F7F7F4] dark:bg-[#1B222B] px-3 py-2"
                                  >
                                    <span className="text-[12.5px] truncate">{email}</span>
                                    <ZinqSelect
                                      aria-label={`Role for ${email}`}
                                      size="sm"
                                      align="right"
                                      className="min-w-[140px]"
                                      value={editMemberRoles[email] || "member"}
                                      onChange={(val) =>
                                        setEditMemberRoles((prev) => ({
                                          ...prev,
                                          [email]: val as "manager" | "member" | "readonly",
                                        }))
                                      }
                                      options={[
                                        { value: "member", label: "Can reply" },
                                        { value: "manager", label: "Manager" },
                                        { value: "readonly", label: "Read-only" },
                                      ]}
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="grid sm:grid-cols-2 gap-3">
                            <div>
                              <label className={labelCls}>Default assignee for new mail</label>
                              <ZinqSelect
                                aria-label="Default assignee"
                                size="sm"
                                className="w-full"
                                value={editSharedSettings.defaultAssigneeUserId}
                                onChange={(val) =>
                                  setEditSharedSettings((prev) => ({
                                    ...prev,
                                    defaultAssigneeUserId: val,
                                  }))
                                }
                                options={[
                                  { value: "", label: "Unassigned" },
                                  ...users
                                    .filter((u) => selectedTargets.has(u.email.toLowerCase()))
                                    .map((u) => ({ value: u.id, label: u.email })),
                                ]}
                              />
                            </div>
                            <div className="flex items-end pb-1">
                              <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editSharedSettings.autoReplyEnabled}
                                  onChange={(e) =>
                                    setEditSharedSettings((prev) => ({
                                      ...prev,
                                      autoReplyEnabled: e.target.checked,
                                    }))
                                  }
                                  className="rounded border-[#C9CDC2] text-[#E8693A] focus:ring-[#E8693A]"
                                />
                                <span>Auto-acknowledge incoming mail</span>
                              </label>
                            </div>
                          </div>

                          {editSharedSettings.autoReplyEnabled && (
                            <div className="space-y-2 rounded-[12px] border border-[#E3E6DE] dark:border-[#262E38] p-3">
                              <div>
                                <label className={labelCls}>Auto-reply subject</label>
                                <input
                                  value={editSharedSettings.autoReplySubject}
                                  onChange={(e) =>
                                    setEditSharedSettings((prev) => ({
                                      ...prev,
                                      autoReplySubject: e.target.value,
                                    }))
                                  }
                                  placeholder="We received your message"
                                  className={inputCls}
                                />
                              </div>
                              <div>
                                <label className={labelCls}>Auto-reply message</label>
                                <textarea
                                  rows={2}
                                  value={editSharedSettings.autoReplyBody}
                                  onChange={(e) =>
                                    setEditSharedSettings((prev) => ({
                                      ...prev,
                                      autoReplyBody: e.target.value,
                                    }))
                                  }
                                  placeholder="Thanks for reaching out. Someone from our team will reply soon."
                                  className={`${inputCls} !h-auto py-2`}
                                />
                              </div>
                            </div>
                          )}

                          <div>
                            <label className={labelCls}>Shared signature (used when replying as {a.address})</label>
                            <textarea
                              rows={2}
                              value={editSharedSettings.signature}
                              onChange={(e) =>
                                setEditSharedSettings((prev) => ({
                                  ...prev,
                                  signature: e.target.value,
                                }))
                              }
                              placeholder={`Best regards,\nThe Support Team`}
                              className={`${inputCls} !h-auto py-2`}
                            />
                          </div>
                        </div>
                      )}

                      {a.type === "group" && (
                        <div className="pt-2 border-t border-[#EEF0E9] dark:border-[#262E38]">
                          <label className={labelCls}>Who can email this group</label>
                          <ZinqSelect
                            aria-label="Who can email this group"
                            size="sm"
                            className="max-w-xs"
                            value={editGroupPermission}
                            onChange={(val) => setEditGroupPermission(val as "anyone" | "org_only")}
                            options={[
                              { value: "anyone", label: "Anyone (external & team)" },
                              { value: "org_only", label: "Organisation members only" },
                            ]}
                          />
                        </div>
                      )}

                      <div className="flex justify-end gap-2">
                        <button type="button" className={btnSecondary} onClick={() => setEditingAliasId(null)}>
                          Cancel
                        </button>
                        <button type="submit" disabled={savingAlias} className={btnPrimary}>
                          {savingAlias ? "Saving..." : "Save changes"}
                        </button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );

  const settingsPage = (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle="Your organisation's name and the defaults for new mailboxes." />
      <form onSubmit={handleSaveOrg} className={`${card} divide-y divide-[#EEF0E9] dark:divide-[#262E38]`}>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Organisation name</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">Shown to your team and on invoices.</div>
          </div>
          <div className="md:col-span-2">
            <input required value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Your company" className={`${inputCls} max-w-md`} />
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Storage per mailbox</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
              New mailboxes get this size. You can change one mailbox on the Mailboxes page.
              {pooledQuota > 0 ? ` Your plan has ${formatBytes(pooledQuota)} to share.` : ""}
            </div>
          </div>
          <div className="md:col-span-2 flex items-center gap-2 max-w-md">
            <input
              type="number"
              min={1}
              max={1000}
              step={1}
              value={Math.max(1, Math.round(defaultQuotaMb / 1024))}
              onChange={(e) => setDefaultQuotaMb(Math.max(1, Number(e.target.value)) * 1024)}
              className={`${inputCls} w-28`}
            />
            <span className="text-[13px] text-[#5A6370] dark:text-[#9AA3AE] whitespace-nowrap">GB per mailbox</span>
          </div>
          <label className="md:col-start-2 md:col-span-2 flex items-center gap-2 text-[13px] cursor-pointer">
            <input
              type="checkbox"
              checked={applyQuotaToAll}
              onChange={(e) => setApplyQuotaToAll(e.target.checked)}
              className="h-4 w-4 accent-[#E8693A]"
            />
            Also apply to the {users.length} existing mailbox{users.length === 1 ? "" : "es"}
          </label>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Webmail address</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">Where your team signs in.</div>
          </div>
          <div className="md:col-span-2 font-mono text-[13px] flex items-center">{typeof window !== "undefined" ? window.location.host : ""}</div>
        </div>
        <div className="p-4 flex justify-end bg-[#FAFAF7] dark:bg-[#11151B] rounded-b-[14px]">
          <button type="submit" className={btnPrimary}>
            Save changes
          </button>
        </div>
      </form>

      <form onSubmit={handleSaveMailPolicy} className={`${card} divide-y divide-[#EEF0E9] dark:divide-[#262E38]`}>
        <div className="p-5">
          <div className="text-[15px] font-semibold">Organisation mail policies</div>
          <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
            Enforced across every mailbox in your organisation.
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Outbound disclaimer</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
              Appended automatically to every outgoing email.
            </div>
          </div>
          <div className="md:col-span-2">
            <textarea
              rows={3}
              value={policyDisclaimer}
              onChange={(e) => setPolicyDisclaimer(e.target.value)}
              placeholder="Confidentiality notice: This email is intended only for the named recipient..."
              className={`${inputCls} !h-auto py-2 max-w-xl`}
            />
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Blocked attachment types</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
              Comma-separated file extensions blocked on outbound mail (in addition to executables).
            </div>
          </div>
          <div className="md:col-span-2">
            <input
              value={policyBlockedExts}
              onChange={(e) => setPolicyBlockedExts(e.target.value)}
              placeholder="zip, iso, dmg, html"
              className={`${inputCls} max-w-md`}
            />
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Max attachment size (MB)</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
              Set to 0 to use your plan&apos;s default limit.
            </div>
          </div>
          <div className="md:col-span-2">
            <input
              type="number"
              min={0}
              max={100}
              value={policyMaxAttMb}
              onChange={(e) => setPolicyMaxAttMb(Number(e.target.value))}
              className={`${inputCls} w-28`}
            />
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Compliance auto-BCC</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
              Silently copy all outgoing mail to an archive mailbox.
            </div>
          </div>
          <div className="md:col-span-2">
            <input
              type="email"
              value={policyAutoBcc}
              onChange={(e) => setPolicyAutoBcc(e.target.value)}
              placeholder="archive@yourcompany.com"
              className={`${inputCls} max-w-md`}
            />
          </div>
        </div>
        <div className="p-4 flex justify-end bg-[#FAFAF7] dark:bg-[#11151B] rounded-b-[14px]">
          <button type="submit" disabled={savingPolicy} className={btnPrimary}>
            {savingPolicy ? "Saving..." : "Save mail policies"}
          </button>
        </div>
      </form>

      <div className={`${card} divide-y divide-[#EEF0E9] dark:divide-[#262E38]`}>
        <div className="p-5">
          <div className="text-[15px] font-semibold">Workspace logo &amp; BIMI</div>
          <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
            Show your company logo in Zinq Mail and publish a BIMI record so supported email clients display your brand next to your emails.
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4 items-center">
          <div>
            <div className="text-[14px] font-semibold">Organisation logo</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
              PNG, JPEG, WebP, or SVG (max 300 KB).
            </div>
          </div>
          <div className="md:col-span-2 flex flex-wrap items-center gap-3">
            {orgLogoUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={orgLogoUrl} alt={orgDisplayName} className="h-11 w-11 rounded-[10px] object-contain border border-[#E3E6DE] dark:border-[#262E38] bg-white p-1" />
              </>
            ) : (
              <span className="h-11 w-11 rounded-[10px] bg-[#E8693A] text-[#11151B] grid place-items-center font-bold">
                {orgDisplayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <label className={`${btnSecondary} cursor-pointer`}>
              {savingBranding ? "Uploading..." : "Upload logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={onLogoFileChange}
                className="hidden"
              />
            </label>
            {orgLogoUrl && (
              <button
                type="button"
                disabled={savingBranding}
                onClick={() => void saveBranding({ logoDataUrl: "" })}
                className={btnSecondary}
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">BIMI SVG logo</div>
            <div className="text-[12.5px] text-[#5A6370] dark:text-[#9AA3AE]">
              Gmail and Apple Mail require the strict <strong className="font-semibold">SVG Tiny PS</strong> format (a normal SVG export will often be ignored). Requires DMARC set to <code className="font-mono">p=quarantine</code> or <code className="font-mono">p=reject</code>.
            </div>
          </div>
          <div className="md:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className={`${btnSecondary} cursor-pointer`}>
                Upload BIMI SVG
                <input
                  type="file"
                  accept=".svg,image/svg+xml"
                  onChange={onBimiFileChange}
                  className="hidden"
                />
              </label>
              {bimiSvg && (
                <>
                  <StatusPill tone="success">BIMI SVG hosted</StatusPill>
                  <button
                    type="button"
                    disabled={savingBranding}
                    onClick={() => void saveBranding({ bimiSvg: "" })}
                    className={btnSecondary}
                  >
                    Remove SVG
                  </button>
                </>
              )}
            </div>
            {bimiSvg && primaryDomain && (
              <div className="rounded-[10px] bg-[#F7F7F4] dark:bg-[#0D1014] border border-[#E3E6DE] dark:border-[#262E38] p-3 text-[12px] space-y-1">
                <div className="font-semibold text-[#5A6370] dark:text-[#9AA3AE]">
                  Add this TXT record to your DNS for {primaryDomain}:
                </div>
                <div className="font-mono break-all">
                  <span className="text-[#B4481C] dark:text-[#E8693A]">default._bimi.{primaryDomain}</span>
                  {" → "}
                  {`v=BIMI1; l=${typeof window !== "undefined" ? window.location.origin : "https://app.zinqmail.com"}/api/bimi/logo.svg?domain=${primaryDomain};`}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const pageIntro: Partial<Record<Tab, { title: string; subtitle: string }>> = {
    import: { title: "Import mail", subtitle: "Copy existing email into Zinq from Gmail, Microsoft 365, Zoho or any IMAP server, or upload an .mbox file. Imports resume if they stop." },
    deliverability: { title: "Deliverability & Queue", subtitle: "Outbound delivery health, DNS authentication status, and retry queue for your organisation." },
    logs: { title: "Message trace & audit log", subtitle: "Trace inbound and outbound mail delivery, and review every admin change in your organisation." },
    billing: { title: "Plan & billing", subtitle: "One flat price for the whole organisation, however many people you add." },
    enterprise: { title: "Security & compliance", subtitle: "Two-factor rules, allowed networks and the security log, plus single sign-on and retention for teams with stricter rules." },
  };

  /* ---------- shell ---------- */

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex text-[#11151B] dark:text-[#EEF1EA]"
    >
      <aside className="hidden lg:flex w-[260px] shrink-0 flex-col bg-[#11151B] text-[#EEF1EA] sticky top-0 h-screen">
        <div className="px-5 pt-5 pb-4 flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/zinq-logo-dark.svg" alt="Zinq Mail" className="h-[24px] w-auto" />
          <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-white/5 text-[#9AA3AE]">Admin</span>
        </div>

        <div className="mx-3 mb-3 flex items-center gap-2.5 p-2.5 rounded-[12px] bg-[#1B222B]">
          {orgLogoUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={orgLogoUrl} alt={orgDisplayName} className="w-9 h-9 shrink-0 rounded-[9px] object-contain bg-white p-0.5" />
            </>
          ) : (
            <span className="w-9 h-9 shrink-0 rounded-[9px] bg-[#E8693A] text-[#11151B] grid place-items-center font-[family-name:var(--font-display)] font-bold text-[15px]">
              {orgDisplayName.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[13.5px] font-semibold truncate">{orgDisplayName}</div>
            <div className="text-[11.5px] text-[#9AA3AE] truncate">
              {usage ? `${usage.plan.name} · ${billingLabel[billingState] || billingState}` : primaryDomain}
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 space-y-4">
          {navGroups.map((g, i) => (
            <div key={i}>
              {g.label && <div className="px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#5A6370]">{g.label}</div>}
              <div className="space-y-0.5">
                {g.items.map(([key, label, Icon, badge]) => {
                  const active = tab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTab(key)}
                      className={`relative w-full h-9 px-2.5 rounded-lg flex items-center gap-2.5 text-[13.5px] transition cursor-pointer ${
                        active ? "bg-[#1B222B] text-[#EEF1EA] font-medium" : "text-[#9AA3AE] hover:bg-white/[0.04] hover:text-[#EEF1EA]"
                      }`}
                    >
                      {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#E8693A]" />}
                      <Icon className={`h-4 w-4 ${active ? "text-[#E8693A]" : ""}`} strokeWidth={1.75} />
                      <span className="flex-1 text-left">{label}</span>
                      {badge === "!" ? (
                        <span className="h-2 w-2 rounded-full bg-[#E9A23B]" title="Needs attention" />
                      ) : (
                        badge && <span className="text-[11.5px] tabular-nums text-[#5A6370]">{badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 space-y-2">
          <div className="p-3 rounded-[12px] bg-[#1B222B] space-y-2">
            <div className="flex justify-between text-[11.5px]">
              <span className="text-[#9AA3AE]">Storage</span>
              <span className="tabular-nums">
                {formatBytes(storageUsed)}
                {pooledQuota > 0 && <span className="text-[#5A6370]"> / {formatBytes(pooledQuota)}</span>}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[#262E38] overflow-hidden">
              <div className="h-full rounded-full bg-[#E8693A]" style={{ width: `${Math.max(storagePct, storageUsed > 0 ? 2 : 0)}%` }} />
            </div>
          </div>
          {isPlatformAdmin && (
            <Link href="/superadmin" className="h-10 px-3 rounded-[10px] flex items-center gap-2.5 text-[13px] text-[#EEF1EA] hover:bg-white/[0.04] transition">
              <ShieldCheck className="h-4 w-4 text-[#E8693A]" strokeWidth={1.75} />
              <span className="flex-1">Platform admin</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[#5A6370]" />
            </Link>
          )}
          <Link href="/" className="h-10 px-3 rounded-[10px] flex items-center gap-2.5 text-[13px] text-[#EEF1EA] hover:bg-white/[0.04] transition">
            <Mail className="h-4 w-4 text-[#9AA3AE]" strokeWidth={1.75} />
            <span className="flex-1">Open webmail</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[#5A6370]" />
          </Link>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={{
            backgroundColor: "var(--env-card-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="h-[52px] shrink-0 border-b sticky top-0 z-20 px-5 lg:px-8 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 text-[13px] min-w-0">
            <span className="text-[#5A6370] dark:text-[#9AA3AE] truncate">{orgDisplayName}</span>
            <ChevronRight className="h-3.5 w-3.5 text-[#9AA3AE]" />
            <span className="font-medium truncate">{activeLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            {domains.some((d) => !d.verified) && tab !== "domains" && (
              <button type="button" onClick={() => setTab("domains")} className="hidden sm:inline-flex cursor-pointer">
                <StatusPill tone="warning">A domain needs DNS</StatusPill>
              </button>
            )}
            <Link href="/" className="lg:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-[#E3E6DE] dark:border-[#262E38] text-[13px] font-medium">
              <Send className="h-3.5 w-3.5" /> Mail
            </Link>
          </div>
        </header>

        <div className="lg:hidden border-b border-[#E3E6DE] dark:border-[#262E38] overflow-x-auto">
          <div className="flex gap-1 px-4 py-2 w-max">
            {allItems.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`h-8 px-3 rounded-lg text-[13px] font-medium whitespace-nowrap cursor-pointer ${
                  tab === key ? "bg-[#11151B] text-[#EEF1EA] dark:bg-[#EEF1EA] dark:text-[#11151B]" : "text-[#5A6370] dark:text-[#9AA3AE]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <main className="flex-1 px-5 lg:px-8 py-7">
          <div className="max-w-6xl mx-auto">
            {tab === "overview" && overview}
            {tab === "users" && mailboxes}
            {tab === "domains" && domainsPage}
            {tab === "aliases" && aliasesPage}
            {tab === "org" && settingsPage}
            {(tab === "import" || tab === "deliverability" || tab === "logs" || tab === "billing" || tab === "enterprise") && (
              <div className="space-y-5">
                <PageHeader title={pageIntro[tab]!.title} subtitle={pageIntro[tab]!.subtitle} />
                {tab === "import" && <MigrationPanel users={users} domains={domains} onNotify={notify} />}
                {tab === "deliverability" && <DeliverabilityPanel />}
                {tab === "logs" && <LogsTracePanel />}
                {tab === "billing" && <BillingPanel onNotify={notify} />}
                {tab === "enterprise" && <OrgSecurityPanel onNotify={notify} />}
                {tab === "enterprise" && <EnterprisePanel onNotify={notify} edition={edition} onSeePlans={() => setTab("billing")} />}
              </div>
            )}
          </div>
        </main>
      </div>

      {toast && (
        <div role="status" className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 h-11 rounded-[12px] bg-[#11151B] text-[#EEF1EA] text-[13px] font-medium shadow-lg">
          <CheckCircle2 className="h-4 w-4 text-[#E8693A]" />
          {toast}
        </div>
      )}
    </div>
  );
}
