"use client";

import { showNumericDay } from "@/lib/date-display";
import React, { useEffect, useMemo, useState } from "react";
import { SendingPausedBanner } from "./SendingPausedBanner";
import Link from "next/link";
import { AccountMenu } from "./AccountMenu";
import { UserAvatar } from "./UserAvatar";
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
  BarChart3,
  Pencil,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import { sendingStateFor, type DnsLookups } from "@/lib/mail/domain-setup";
import { applyZinqTheme, resolveActiveTheme, syncCompanyBranding } from "@/lib/themes";
import { DnsSetupCard } from "./DnsSetupCard";
import { DomainAddForm } from "./DomainAddForm";
import { MigrationPanel } from "./MigrationPanel";
import { mailboxesToCsv } from "@/lib/admin/mailbox-csv";
import { EnterprisePanel } from "./EnterprisePanel";
import { OrgSecurityPanel } from "./OrgSecurityPanel";
import { AdminAddressRequests } from "@/components/AdminAddressRequests";
import { AdminDelegationsPanel } from "./AdminDelegationsPanel";
import { AdminDeleteOrgCard } from "./AdminDeleteOrgCard";
import { BillingPanel } from "./BillingPanel";
import { CompanyBrandingCard, type BrandingPatch, type BrandingState } from "./CompanyBrandingCard";
import { CompanySignatureCard } from "./CompanySignatureCard";
import { DeliverabilityPanel } from "./DeliverabilityPanel";
import { LogsTracePanel } from "./LogsTracePanel";
import { UsageReportPanel } from "./UsageReportPanel";
import { requestFailed, sendRequest } from "@/lib/client-request";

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
  must_change_password?: number;
  forward_to?: string;
  last_seen_at?: string | null;
  created_at?: string;
  avatar_color?: string;
  avatar_url?: string;
}

interface InviteRow {
  id: string;
  email: string;
  name: string;
  role: string;
  personal_email: string;
  expires_at: string;
  created_at: string;
}

interface QuarantineRow {
  id: string;
  sender_email: string;
  recipient_email: string;
  subject: string;
  reason: string;
  kind: string;
  created_at: string;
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

type Tab = "overview" | "usage" | "users" | "domains" | "aliases" | "quarantine" | "import" | "deliverability" | "logs" | "billing" | "enterprise" | "org";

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
  return showNumericDay(new Date(ts));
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

function daysUntil(dateText?: string | null): number | null {
  if (!dateText) return null;
  const t = new Date(dateText.includes("T") ? dateText : dateText.replace(" ", "T") + "Z").getTime();
  if (Number.isNaN(t)) return null;
  return Math.ceil((t - Date.now()) / 86_400_000);
}

/* ---------- small building blocks ---------- */

const card = "rounded-2xl bg-[var(--env-card-bg)] text-[var(--env-text)] border border-[var(--env-card-border)]";
const inputCls =
  "w-full h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[13px] text-[var(--env-text)] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/20 focus:border-[var(--env-accent)] transition";
const labelCls = "block text-xs font-medium text-[var(--env-muted)] mb-1.5";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full sl-btn-primary text-[13px] font-medium transition cursor-pointer disabled:opacity-50";
const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[var(--env-text)] hover:bg-[var(--env-row-hover)] text-[13px] font-medium transition cursor-pointer zinq-press";
const iconBtn =
  "h-8 w-8 inline-grid place-items-center rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)] transition cursor-pointer zinq-press";

function Meter({ value, tone = "copper" }: { value: number; tone?: "copper" | "warning" | "danger" }) {
  const color = tone === "danger" ? "bg-[var(--env-danger)]" : tone === "warning" ? "bg-[var(--env-warning)]" : "bg-[var(--env-accent)]";
  return (
    <div className="h-1.5 w-full rounded-full bg-[var(--sl-muted)] overflow-hidden">
      <div className={`h-full rounded-full ${color} transition-[width]`} style={{ width: `${Math.max(value, value > 0 ? 2 : 0)}%` }} />
    </div>
  );
}

function StatusPill({ tone, children }: { tone: "success" | "warning" | "danger" | "neutral" | "info"; children: React.ReactNode }) {
  const map = {
    success: "bg-[var(--env-success)]/10 text-[var(--env-success)]",
    warning: "bg-[var(--env-warning)]/10 text-[var(--env-warning)]",
    danger: "bg-[var(--env-danger)]/10 text-[var(--env-danger)]",
    info: "bg-[var(--env-info)]/10 text-[var(--env-info)]",
    neutral: "bg-[var(--sl-muted)] text-[var(--env-muted)]",
  } as const;
  const dot = {
    success: "bg-[var(--env-success)]",
    warning: "bg-[var(--env-warning)]",
    danger: "bg-[var(--env-danger)]",
    info: "bg-[var(--env-info)]",
    neutral: "bg-[var(--env-muted)]",
  } as const;
  return (
    <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap ${map[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot[tone]}`} />
      {children}
    </span>
  );
}

function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.015em]">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-[13px] text-[var(--env-muted)] max-w-2xl">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function EmptyState({ icon: Icon, title, text, action }: { icon: React.ElementType; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="px-6 py-12 flex flex-col items-center text-center">
      <span className="h-11 w-11 rounded-2xl bg-[var(--env-accent-soft)] grid place-items-center mb-3">
        <Icon className="h-5 w-5 text-[var(--env-accent-ink)]" strokeWidth={1.75} />
      </span>
      <div className="text-[14px] font-semibold">{title}</div>
      <p className="mt-1 text-[13px] text-[var(--env-muted)] max-w-sm">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------- console ---------- */

const SHARED_REPLY_SUBJECT = "We received your message";
const SHARED_REPLY_BODY = "Thanks for reaching out. Someone from our team will reply soon.";

export function AdminConsole() {
  const [tab, setTab] = useState<Tab>(() =>
    typeof window === "undefined"
      ? "overview"
      : window.location.search.includes("billing=")
        ? "billing"
        : window.location.search.includes("import=")
          ? "import"
          : "overview"
  );
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [edition, setEdition] = useState<string>("community");
  const [me, setMe] = useState<{
    user: { name: string; email: string; role: string; avatar_color: string };
    userAvatarUrl: string;
    planLabel: string;
    edition: string;
  } | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [actorId, setActorId] = useState<string>("");
  const [actorRole, setActorRole] = useState<string>("admin");
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [billing, setBilling] = useState<{ state: string; trialDaysLeft: number | null; message: string | null } | null>(null);
  const [totalStorage, setTotalStorage] = useState(0);
  const [users, setUsers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [quarantineItems, setQuarantineItems] = useState<QuarantineRow[]>([]);
  const [appPasswordsCount, setAppPasswordsCount] = useState(0);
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
  const [createMode, setCreateMode] = useState<"invite" | "temp_password">("invite");
  const [newName, setNewName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newDomainId, setNewDomainId] = useState("");
  const [newPersonalEmail, setNewPersonalEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"member" | "admin" | "owner">("member");
  const [usageSort, setUsageSort] = useState<"default" | "desc" | "asc">("default");
  const [offboardUser, setOffboardUser] = useState<MemberRow | null>(null);
  const [offboardMode, setOffboardMode] = useState<"forward" | "shared" | "move" | "delete">("forward");
  const [offboardForwardTo, setOffboardForwardTo] = useState("");
  const [offboardTargetUserId, setOffboardTargetUserId] = useState("");
  const [offboardSharedIds, setOffboardSharedIds] = useState<string[]>([]);
  const [offboardBusy, setOffboardBusy] = useState(false);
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
  const [policyDisclaimerEnabled, setPolicyDisclaimerEnabled] = useState(true);
  const [policyBlockedExts, setPolicyBlockedExts] = useState("");
  const [policyAutoBcc, setPolicyAutoBcc] = useState("");
  const [policyMaxAttMb, setPolicyMaxAttMb] = useState(0);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [branding, setBranding] = useState<BrandingState>({ logoDataUrl: "", logoDarkDataUrl: "", accent: "", lookAllowed: false });
  const orgLogoUrl = branding.logoDataUrl;
  const [bimiSvg, setBimiSvg] = useState("");
  const [savingBranding, setSavingBranding] = useState(false);

  // Domains
  const [openDomainId, setOpenDomainId] = useState("");
  const [verifyingId, setVerifyingId] = useState("");
  const [verifyResults, setVerifyResults] = useState<
    Record<string, { verified: boolean; checks?: DnsLookups; sendingStatus?: string | null }>
  >({});

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function loadAll() {
    setError("");
    try {
      const [orgRes, usersRes, domRes, aliasRes, jobsRes, meRes, policyRes, brandRes, quarRes] = await Promise.all([
        fetch("/api/admin/org"),
        fetch("/api/admin/users"),
        fetch("/api/domains"),
        fetch("/api/admin/aliases"),
        fetch("/api/admin/migrations").catch(() => null),
        fetch("/api/auth/me").catch(() => null),
        fetch("/api/admin/org-mail-policy").catch(() => null),
        fetch("/api/admin/branding").catch(() => null),
        fetch("/api/admin/quarantine").catch(() => null),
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
      if (meData?.user) syncCompanyBranding(meData.companyBranding);
      const policyData = policyRes && policyRes.ok ? await policyRes.json().catch(() => null) : null;
      const brandData = brandRes && brandRes.ok ? await brandRes.json().catch(() => null) : null;
      const quarData = quarRes && quarRes.ok ? await quarRes.json().catch(() => ({})) : {};
      setQuarantineItems(Array.isArray(quarData.items) ? quarData.items : []);
      if (brandData) {
        setBranding(brandData);
        setBimiSvg(brandData.bimiSvg || "");
      }
      if (policyData?.policy) {
        setPolicyDisclaimer(policyData.policy.outboundDisclaimer || "");
        setPolicyDisclaimerEnabled(policyData.policy.disclaimerEnabled !== false);
        setPolicyBlockedExts((policyData.policy.blockedExtensions || []).join(", "));
        setPolicyAutoBcc(policyData.policy.autoBccCompliance || "");
        setPolicyMaxAttMb(Number(policyData.policy.maxAttachmentMb || 0));
      }
      if (meData?.user) {
        setMe({
          user: meData.user,
          userAvatarUrl: meData.userAvatarUrl || "",
          planLabel: meData.planLabel || "",
          edition: meData.edition || "community",
        });
        setActorId(meData.user.id || "");
        setActorRole(meData.user.role || "admin");
        setIsPlatformAdmin(meData.isPlatformAdmin === true);
      }

      setOrg(orgData.org || null);
      setTotalStorage(Number(orgData.stats?.totalStorageBytes) || 0);
      setAppPasswordsCount(Number(orgData.stats?.appPasswordsCount) || 0);
      if (orgData.edition) setEdition(orgData.edition);
      setUsage(orgData.usage || null);
      setBilling(orgData.billing || null);
      if (orgData.org) {
        setOrgName(orgData.org.name);
        setDefaultQuotaMb(Math.round((orgData.org.default_quota_bytes || 5368709120) / (1024 * 1024)));
      }
      setUsers(usersData.users || []);
      setInvites(usersData.invites || []);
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
      const res = await sendRequest(`/api/domains/${id}/verify`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return false;
      setVerifyResults((prev) => ({ ...prev, [id]: data }));
      await loadAll();
      return true;
    } finally {
      setVerifyingId("");
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (createMode === "invite") {
      const res = await sendRequest("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          username: newUsername,
          domainId: newDomainId || domains[0]?.id,
          personalEmail: newPersonalEmail,
          role: newRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || "Could not send invitation");
      setNewName("");
      setNewUsername("");
      setNewPersonalEmail("");
      setPanel("");
      notify(
        data.emailSent
          ? `Invitation sent to ${data.invite.personal_email}`
          : `Invite created for ${data.invite.email}`
      );
      void loadAll();
      return;
    }

    const res = await sendRequest("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName,
        username: newUsername,
        domainId: newDomainId || domains[0]?.id,
        password: newPassword,
        role: newRole,
        temporaryPassword: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Could not create the mailbox");
    setNewName("");
    setNewUsername("");
    setNewPassword("");
    setPanel("");
    notify(`Created ${data.user.email} (temporary password)`);
    void loadAll();
  }

  async function handleResendInvite(inv: InviteRow) {
    const res = await sendRequest(`/api/admin/invites/${inv.id}`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not resend invitation");
    notify(`Invitation resent to ${inv.personal_email}`);
    void loadAll();
  }

  async function handleCancelInvite(inv: InviteRow) {
    const res = await sendRequest(`/api/admin/invites/${inv.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not cancel invitation");
    notify(`Cancelled invitation for ${inv.email}`);
    void loadAll();
  }

  async function handleOffboardSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!offboardUser) return;
    setOffboardBusy(true);
    try {
      const res = await sendRequest(`/api/admin/users/${offboardUser.id}/offboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: offboardMode,
          forwardTo: offboardMode === "forward" ? offboardForwardTo.trim() : undefined,
          targetUserId: offboardMode === "move" ? offboardTargetUserId : undefined,
          sharedMemberIds: offboardMode === "shared" ? offboardSharedIds : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return notify(data.error || "Could not remove user");
      notify(`Removed ${offboardUser.email}`);
      setOffboardUser(null);
      setDetailUserId(null);
      void loadAll();
    } finally {
      setOffboardBusy(false);
    }
  }

  async function handleRequirePasswordChange(u: MemberRow) {
    const res = await sendRequest(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requirePasswordChange: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not require password change");
    notify(`${u.email} will change their password at next sign-in`);
    void loadAll();
    void openUserDetail(u);
  }

  async function handleReleaseQuarantine(id: string) {
    const res = await sendRequest(`/api/admin/quarantine/${id}/release`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not release message");
    notify("Message released to inbox");
    void loadAll();
  }

  async function handleDeleteQuarantine(id: string) {
    const res = await sendRequest(`/api/admin/quarantine/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not delete message");
    notify("Quarantined message deleted");
    void loadAll();
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    const res = await sendRequest("/api/admin/users/bulk", {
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
    const res = await sendRequest(`/api/admin/users/${u.id}`, {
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
    const res = await sendRequest(`/api/admin/users/${u.id}`, {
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
    const res = await sendRequest(`/api/admin/users/${u.id}/reset-password`, {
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
      const res = await sendRequest("/api/admin/users/bulk", {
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
      const res = await sendRequest(`/api/admin/users/${detailUserId}`, {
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
    const res = await sendRequest(`/api/admin/users/${u.id}`, {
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
    const res = await sendRequest(`/api/admin/users/${u.id}`, {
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
    const res = await sendRequest(`/api/admin/users/${u.id}`, {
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
    const res = await sendRequest(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quotaMb: Math.round(gb * 1024) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not change the storage");
    notify(`${u.email} now has ${gb} GB`);
    void loadAll();
  }

  function openOffboard(u: MemberRow) {
    setOffboardUser(u);
    setOffboardMode("forward");
    setOffboardForwardTo("");
    const other = users.find((x) => x.id !== u.id && x.status === "active");
    setOffboardTargetUserId(other?.id || "");
    setOffboardSharedIds(actorId && actorId !== u.id ? [actorId] : other ? [other.id] : []);
  }

  async function handleDeleteUser(u: MemberRow) {
    openOffboard(u);
  }

  async function handleCreateAlias(e: React.FormEvent) {
    e.preventDefault();
    const targets = aliasTargets.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    const res = await sendRequest("/api/admin/aliases", {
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
    const res = await sendRequest(`/api/admin/aliases/${a.id}`, { method: "DELETE" });
    if (await requestFailed(res, "Could not remove the address. Please try again.")) return;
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
      const res = await sendRequest(`/api/admin/aliases/${a.id}`, {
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
    const res = await sendRequest(`/api/domains/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.canMoveTo?.id) {
      const target = data.canMoveTo as { id: string; name: string };
      if (!window.confirm(`${data.error}\n\nMove those mailboxes to @${target.name} and remove ${name}?`)) return;
      const moveRes = await sendRequest(`/api/domains/${id}?moveTo=${encodeURIComponent(target.id)}`, {
        method: "DELETE",
      });
      const moveData = await moveRes.json().catch(() => ({}));
      if (!moveRes.ok) return notify(moveData.error || "Could not remove the domain");
      notify(`Moved mailboxes to @${target.name} and removed ${name}`);
      void loadAll();
      return;
    }
    if (!res.ok) return notify(data.error || "Could not remove the domain");
    notify(`Removed ${name}`);
    void loadAll();
  }

  /** Returns a plain error for the add-domain field, or null when the domain was added. */
  async function handleAddDomain(name: string): Promise<string | null> {
    const res = await sendRequest("/api/domains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error || "Could not add the domain";
    setOpenDomainId(data.domain.id);
    notify(`Added ${data.domain.name}. Next: add its DNS records.`);
    await loadAll();
    return null;
  }

  async function handleSetCatchAll(domainId: string, userId: string) {
    const res = await sendRequest(`/api/domains/${domainId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catchAllUserId: userId || null }),
    });
    if (await requestFailed(res, "Could not change the catch-all. Please try again.")) return;
    if (res.ok) {
      notify(userId ? "Catch-all turned on" : "Catch-all turned off");
      void loadAll();
    }
  }

  async function handleSaveOrg(e: React.FormEvent) {
    e.preventDefault();
    const res = await sendRequest("/api/admin/org", {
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
      const res = await sendRequest("/api/admin/org-mail-policy", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outboundDisclaimer: policyDisclaimer,
          disclaimerEnabled: policyDisclaimerEnabled,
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

  async function saveBranding(patch: BrandingPatch & { bimiSvg?: string }) {
    setSavingBranding(true);
    try {
      const res = await sendRequest("/api/admin/branding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return notify(data.error || "Could not update branding");
      setBranding((current) => ({ ...current, ...data }));
      syncCompanyBranding(data.companyBranding);
      setBimiSvg(data.bimiSvg || "");
      notify("Company branding updated");
    } finally {
      setSavingBranding(false);
    }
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
    const list = users.filter(
      (u) =>
        (statusFilter === "all" || u.status === statusFilter) &&
        (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    );
    if (usageSort === "desc") {
      return [...list].sort((a, b) => (Number(b.storage_used_bytes) || 0) - (Number(a.storage_used_bytes) || 0));
    }
    if (usageSort === "asc") {
      return [...list].sort((a, b) => (Number(a.storage_used_bytes) || 0) - (Number(b.storage_used_bytes) || 0));
    }
    return list;
  }, [users, query, statusFilter, usageSort]);

  if (loading) {
    return (
      <div className="min-h-screen flex bg-[var(--sl-muted)]">
        <aside className="hidden lg:block w-[260px] bg-[var(--env-sidebar-bg)]" />
        <div className="flex-1 p-8 space-y-4 max-w-6xl">
          <div className="h-8 w-48 rounded-xl bg-[var(--sl-muted)] animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-2xl bg-[var(--sl-muted)] animate-pulse" />
            ))}
          </div>
          <div className="h-64 rounded-2xl bg-[var(--sl-muted)] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--sl-muted)] p-6 text-center gap-4">
        <ShieldCheck className="h-8 w-8 text-[var(--env-muted)]" strokeWidth={1.75} />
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
        ["usage", "Usage", BarChart3],
      ],
    },
    {
      label: "Mail",
      items: [
        ["domains", "Domains", Globe, domains.length - verifiedDomains > 0 ? "!" : String(domains.length)],
        ["quarantine", "Quarantine", AlertTriangle, quarantineItems.length ? String(quarantineItems.length) : undefined],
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
      done: domains.some((d) => d.verified),
      title: "Verify domain",
      text: "Add your domain and confirm ownership.",
      go: () => setTab("domains"),
    },
    {
      done:
        domains.length > 0 &&
        verifiedDomains === domains.length &&
        // "setting-up" is on our side, not a record the customer still has to add.
        (!isCloud || domains.every((d) => sendingStateFor(d) !== "waiting")),
      title: "Add DNS (MX, SPF, DKIM, DMARC)",
      text: "Set up receiving and sending records for your domain.",
      go: () => setTab("domains"),
    },
    {
      done: users.length > 1 || invites.length > 0,
      title: "Invite users",
      text: "Send one-time invite links so your team can set their passwords.",
      go: () => {
        setTab("users");
        setPanel("new");
      },
    },
    {
      done: appPasswordsCount > 0,
      title: "Set up phone/desktop apps",
      text: "Create an app password in Settings to connect Apple Mail, Outlook, or Thunderbird.",
      go: () => setTab("org"),
    },
    {
      done: !isCloud || billingState === "active",
      title: "Choose plan",
      text: "Pick a monthly, yearly, or one-time plan for your organisation.",
      go: () => setTab(isCloud ? "billing" : "org"),
    },
  ];
  const setupDone = setupSteps.filter((s) => s.done).length;

  function sendingPill(d: DomainRow) {
    if (!isCloud) return null;
    const s = sendingStateFor(d);
    if (s === "ready") return <StatusPill tone="success">Sending ready</StatusPill>;
    if (s === "waiting") return <StatusPill tone="warning">Sending: waiting for DNS</StatusPill>;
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

      <SendingPausedBanner variant="card" />

      {(billingState === "past_due" || billingState === "canceled") && billing?.message && (
        <div className={`${card} p-4 flex flex-wrap items-center gap-3 justify-between border-[var(--env-danger)]/30`}>
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-[var(--env-danger)]" strokeWidth={1.75} />
            <div className="text-[13.5px]">{billing.message}</div>
          </div>
          <button type="button" className={btnPrimary} onClick={() => setTab("billing")}>
            Open billing
          </button>
        </div>
      )}

      {trialDays !== null && (
        <div className={`${card} p-4 flex flex-wrap items-center gap-3 justify-between border-[var(--env-accent)]/30 bg-[var(--env-accent-soft)]`}>
          <div className="flex items-center gap-3">
            <Clock className="h-5 w-5 text-[var(--env-accent-ink)]" strokeWidth={1.75} />
            <div>
              <div className="text-[14px] font-semibold">
                {trialDays > 0 ? `Your free trial ends in ${trialDays} day${trialDays === 1 ? "" : "s"}` : "Your free trial has ended"}
              </div>
              <div className="text-[13px] text-[var(--env-muted)]">
                Choose a plan to keep sending and receiving. The price stays the same however many people you add.
              </div>
            </div>
          </div>
          <button type="button" className={btnPrimary} onClick={() => setTab("billing")}>
            Choose a plan
          </button>
        </div>
      )}

      <div className="px-4 py-3 rounded-lg bg-[var(--env-card-bg)] border border-[var(--env-card-border)] flex flex-wrap items-center justify-between gap-3 text-[13.5px] tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--env-muted)]">
          <button type="button" onClick={() => setTab("users")} className="hover:text-[var(--env-text)] cursor-pointer">
            <span className="font-semibold text-[var(--env-text)]">{mailboxCount}</span>
            {maxMailboxes > 0 ? ` of ${maxMailboxes} mailboxes` : ` mailbox${mailboxCount === 1 ? "" : "es"}`}
          </button>
          <span aria-hidden className="opacity-40">·</span>
          <span>
            <span className="font-semibold text-[var(--env-text)]">{formatBytes(storageUsed)}</span>
            {pooledQuota > 0 ? ` of ${formatBytes(pooledQuota)}` : " used"}
          </span>
          <span aria-hidden className="opacity-40">·</span>
          <button type="button" onClick={() => setTab("domains")} className="hover:text-[var(--env-text)] cursor-pointer">
            <span className="font-semibold text-[var(--env-text)]">{verifiedDomains}</span>
            {` domain${verifiedDomains === 1 ? "" : "s"} receiving mail`}
          </button>
        </div>
        {(storagePct >= 85 || (maxMailboxes > 0 && pct(mailboxCount, maxMailboxes) >= 85)) && (
          <button
            type="button"
            onClick={() => setTab(isCloud ? "billing" : "org")}
            className="text-[12.5px] font-medium text-[var(--env-warning)] hover:underline cursor-pointer"
          >
            Approaching plan limit
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-5 gap-4 items-start">
        <div className={`${card} ${setupDone < setupSteps.length ? "lg:col-span-3" : "lg:col-span-5"}`}>
          <div className="px-5 pt-4 pb-3 flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold">Domain health</h2>
              <p className="text-[12.5px] text-[var(--env-muted)]">Live from the last DNS check.</p>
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
            <table className="w-full text-left border-t border-[var(--env-card-border)]">
              <tbody className="divide-y divide-[var(--env-card-border)]">
                {domains.map((d) => {
                  const sending = isCloud ? sendingStateFor(d) : "ready";
                  const needsSending = d.verified && sending === "waiting";
                  return (
                    <tr
                      key={d.id}
                      onClick={() => { setOpenDomainId(d.id); setTab("domains"); }}
                      className="hover:bg-[var(--env-row-hover)] transition cursor-pointer"
                    >
                      <td className="px-5 py-3 text-[13.5px] font-medium">
                        {d.name}
                      </td>
                      <td className="px-3 py-3 text-[13px]">
                        {d.verified ? (
                          <span className="text-[var(--env-success)] font-medium">Receiving</span>
                        ) : (
                          <span className="text-[var(--env-warning)] font-medium">DNS needed</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-[13px] text-right">
                        {needsSending ? (
                          <span className="text-[var(--env-warning)] font-medium">
                            Sending not set up - Fix
                          </span>
                        ) : isCloud && sending === "ready" ? (
                          <span className="text-[var(--env-success)] font-medium">Sending ready</span>
                        ) : (
                          <span className="text-[var(--env-muted)]">Sending: setting up</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {setupDone < setupSteps.length && (
        <div className={`${card} lg:col-span-2 p-5`}>
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">Setup</h2>
            <span className="text-[12px] font-medium text-[var(--env-muted)] tabular-nums">
              {setupDone} of {setupSteps.length} done
            </span>
          </div>
          <ul className="mt-3 space-y-1">
            {setupSteps.map((s) => (
              <li key={s.title}>
                <button
                  type="button"
                  onClick={s.go}
                  className="w-full flex items-start gap-3 p-2 -mx-2 rounded-xl text-left hover:bg-[var(--env-row-hover)] transition cursor-pointer"
                >
                  {s.done ? (
                    <CheckCircle2 className="h-[18px] w-[18px] mt-0.5 shrink-0 text-[var(--env-muted)]" strokeWidth={1.75} />
                  ) : (
                    <Circle className="h-[18px] w-[18px] mt-0.5 shrink-0 text-[var(--env-muted)]" strokeWidth={1.75} />
                  )}
                  <span className="min-w-0">
                    <span className={`block text-[13.5px] font-medium ${s.done ? "text-[var(--env-muted)]" : ""}`}>
                      {s.title}
                    </span>
                    {!s.done && <span className="block text-[12.5px] text-[var(--env-muted)]">{s.text}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        )}
      </div>

      <div className={card}>
        <div className="px-5 pt-5 pb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Largest mailboxes</h2>
          <button type="button" className="text-[13px] font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer" onClick={() => setTab("users")}>
            View all
          </button>
        </div>
        <ul className="divide-y divide-[var(--env-border-subtle)]">
          {[...users]
            .sort((a, b) => (Number(b.storage_used_bytes) || 0) - (Number(a.storage_used_bytes) || 0))
            .slice(0, 5)
            .map((u) => (
              <li key={u.id} className="px-5 py-3 flex items-center gap-3">
                <UserAvatar name={u.name} email={u.email} color={u.avatar_color} photoUrl={u.avatar_url} className="size-8 text-[11.5px]" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium truncate">{u.name}</div>
                  <div className="text-[12.5px] text-[var(--env-muted)] truncate">{u.email}</div>
                </div>
                <div className="w-40 hidden sm:block">
                  <div className="flex justify-between text-[12px] text-[var(--env-muted)] mb-1">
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
          <AlertTriangle className="h-4 w-4 text-[var(--env-warning)]" />
          You have used {usage.mailboxUsagePct}% of the mailboxes on your plan.
          <button type="button" className="ml-auto font-semibold text-[var(--env-accent-ink)] hover:underline cursor-pointer" onClick={() => setTab("billing")}>
            See bigger plans
          </button>
        </div>
      )}

      {panel === "new" && (
        <form onSubmit={handleCreateUser} className={`${card} p-5 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold">
                {createMode === "invite" ? "Invite person" : "Create mailbox with temporary password"}
              </h2>
              <p className="text-[12.5px] text-[var(--env-muted)]">
                {createMode === "invite"
                  ? "We email a 7-day single-use link to their personal address so they can set their own password."
                  : "They will be required to choose a new password at first sign-in."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="text-[12.5px] font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                onClick={() => setCreateMode(createMode === "invite" ? "temp_password" : "invite")}
              >
                {createMode === "invite" ? "Set a temporary password instead" : "Send an invite link instead"}
              </button>
              <button type="button" className={iconBtn} onClick={() => setPanel("")} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className={labelCls}>Full name</label>
              <input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full name" className={inputCls} />
            </div>
            <div className="lg:col-span-2">
              <label className={labelCls}>Email address</label>
              <div className="flex">
                <input
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value.toLowerCase())}
                  placeholder="username"
                  className={`${inputCls} rounded-r-none`}
                />
                <ZinqSelect
                  aria-label="Domain"
                  size="field"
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
                size="field"
                value={newRole}
                onChange={(v) => setNewRole(v as "member" | "admin" | "owner")}
                options={[
                  { value: "member", label: "Member", description: "Uses email" },
                  { value: "admin", label: "Admin", description: "Manages people" },
                  ...(actorRole === "owner" ? [{ value: "owner", label: "Owner", description: "Full control" }] : []),
                ]}
              />
            </div>
            {createMode === "invite" ? (
              <div className="sm:col-span-2">
                <label className={labelCls}>Personal email (for the invite link)</label>
                <input
                  type="email"
                  required
                  value={newPersonalEmail}
                  onChange={(e) => setNewPersonalEmail(e.target.value)}
                  placeholder="personal@example.com"
                  className={inputCls}
                />
              </div>
            ) : (
              <div className="sm:col-span-2">
                <label className={labelCls}>Temporary password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className={inputCls}
                />
              </div>
            )}
            <div className="sm:col-span-2 flex items-end justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={() => setPanel("")}>
                Cancel
              </button>
              <button type="submit" className={btnPrimary}>
                {createMode === "invite" ? "Send invite" : "Create mailbox"}
              </button>
            </div>
          </div>
        </form>
      )}

      {invites.length > 0 && (
        <div className={card}>
          <div className="px-4 py-3 border-b border-[var(--env-card-border)] flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Pending invites ({invites.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-[12px] font-medium text-[var(--env-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Person</th>
                  <th className="px-3 py-2.5 font-semibold">Mailbox</th>
                  <th className="px-3 py-2.5 font-semibold">Role</th>
                  <th className="px-3 py-2.5 font-semibold">Sent to</th>
                  <th className="px-3 py-2.5 font-semibold">Expires</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--env-border-subtle)]">
                {invites.map((inv) => {
                  const expired = new Date(inv.expires_at).getTime() <= Date.now();
                  return (
                    <tr key={inv.id} className="hover:bg-[var(--env-row-hover)]">
                      <td className="px-4 py-2.5 font-medium">{inv.name}</td>
                      <td className="px-3 py-2.5">{inv.email}</td>
                      <td className="px-3 py-2.5 capitalize text-[var(--env-muted)]">{inv.role}</td>
                      <td className="px-3 py-2.5 text-[var(--env-muted)]">{inv.personal_email}</td>
                      <td className="px-3 py-2.5 text-[12px] text-[var(--env-muted)]">
                        {expired ? (
                          <StatusPill tone="warning">Expired</StatusPill>
                        ) : (
                          showNumericDay(new Date(inv.expires_at))
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => void handleResendInvite(inv)}
                          className="text-[12.5px] font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                        >
                          Resend
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCancelInvite(inv)}
                          className="text-[12.5px] font-medium text-[var(--env-danger)] hover:underline cursor-pointer"
                        >
                          Cancel
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {panel === "csv" && (
        <form onSubmit={handleBulkImport} className={`${card} p-5 space-y-3`}>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold">Create many mailboxes at once</h2>
              <p className="text-[13px] text-[var(--env-muted)]">
                One person per line: name, username, password, role. They go on the domain you pick.
              </p>
            </div>
            <button type="button" className={iconBtn} onClick={() => setPanel("")} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          <ZinqSelect
            aria-label="Domain for bulk import"
            size="field"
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
              <span className="font-medium text-[var(--env-muted)] text-[12px]">
                Roles distribution
              </span>
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--env-accent)]" />
                  <strong>{owners}</strong> Owner{owners === 1 ? "" : "s"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--env-info)]" />
                  <strong>{admins}</strong> Admin{admins === 1 ? "" : "s"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--env-muted)]" />
                  <strong>{members}</strong> Member{members === 1 ? "" : "s"}
                </span>
              </div>
            </div>
          );
        })()}
        <div className="p-3 flex flex-wrap items-center gap-2 border-b border-[var(--env-border-subtle)]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--env-muted)]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or address" className={`${inputCls} pl-9 h-9`} />
          </div>
          <div className="inline-flex p-0.5 rounded-full bg-[var(--sl-muted)] text-[12.5px]">
            {(["all", "active", "suspended"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`h-8 px-3 rounded-full capitalize font-medium transition cursor-pointer ${
                  statusFilter === f ? "bg-[var(--env-card-bg)] shadow-sm" : "text-[var(--env-muted)] "
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              const blob = new Blob([mailboxesToCsv(users)], { type: "text/csv;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `mailboxes-${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            disabled={users.length === 0}
            className="h-9 px-3.5 rounded-full border border-[var(--env-card-border)] text-[12.5px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50"
            title="Download every mailbox with storage, 2FA and last activity"
          >
            Export CSV
          </button>
        </div>
        {selectedUserIds.length > 0 && (
          <div className="px-4 py-2.5 bg-[var(--env-accent-soft)] border-b border-[var(--env-accent)]/30 flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="font-semibold text-[var(--env-accent-ink)] mr-1">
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
              className="ml-auto text-[12px] text-[var(--env-muted)] hover:underline cursor-pointer"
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
              <thead className="text-[12px] font-medium text-[var(--env-muted)]">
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
                      className="rounded border-[var(--env-card-border)] text-[var(--env-accent-ink)] focus:ring-[var(--env-accent)]"
                    />
                  </th>
                  <th className="px-4 py-3 font-semibold">Person</th>
                  <th className="px-3 py-3 font-semibold">Role</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold">2FA</th>
                  <th className="px-3 py-3 font-semibold">Last sign-in</th>
                  <th className="px-3 py-3 font-semibold w-44">
                    <button
                      type="button"
                      onClick={() =>
                        setUsageSort((s) =>
                          s === "default" ? "desc" : s === "desc" ? "asc" : "default"
                        )
                      }
                      className="inline-flex items-center gap-1 hover:text-[var(--env-text)] cursor-pointer"
                    >
                      Usage {usageSort === "desc" ? "↓" : usageSort === "asc" ? "↑" : ""}
                    </button>
                  </th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--env-border-subtle)]">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="group hover:bg-[var(--env-row-hover)]">
                    <td className="pl-4 pr-1 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${u.email}`}
                        checked={selectedUserIds.includes(u.id)}
                        onChange={() => toggleSelectUser(u.id)}
                        className="rounded border-[var(--env-card-border)] text-[var(--env-accent-ink)] focus:ring-[var(--env-accent)]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void openUserDetail(u)}
                        className="flex items-center gap-3 text-left cursor-pointer group/person"
                      >
                        <UserAvatar name={u.name} email={u.email} color={u.avatar_color} photoUrl={u.avatar_url} className="size-8 text-[11.5px]" />
                        <div className="min-w-0">
                          <div className="font-medium truncate group-hover/person:text-[var(--env-accent-ink)] transition">
                            {u.name}
                          </div>
                          <div className="text-[12.5px] text-[var(--env-muted)] truncate">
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
                        <span className="ml-1.5 text-[12px] text-[var(--env-muted)]">(you)</span>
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
                    <td className="px-3 py-3 text-[12.5px] text-[var(--env-muted)] whitespace-nowrap">
                      {u.last_seen_at ? relDate(u.last_seen_at) : "Never"}
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => handleChangeQuota(u)}
                        title="Change storage"
                        className="text-[12px] text-[var(--env-muted)] mb-1 hover:text-[var(--env-accent-ink)] hover:underline cursor-pointer"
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
                        <button type="button" onClick={() => handleDeleteUser(u)} className={`${iconBtn} hover:!text-[var(--env-danger)] hover:!bg-[var(--env-danger)]/10`} title="Delete mailbox">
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
          className="zinq-drawer fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => setDetailUserId(null)}
        >
          <div
            className="w-full max-w-md h-full overflow-y-auto bg-[var(--env-card-bg)] border-l border-[var(--env-card-border)] p-6 space-y-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {detailData?.user && (
                  <UserAvatar
                    name={detailData.user.name}
                    email={detailData.user.email}
                    color={users.find((u) => u.id === detailData.user.id)?.avatar_color}
                    photoUrl={users.find((u) => u.id === detailData.user.id)?.avatar_url}
                    className="size-8 text-[11.5px]"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold truncate">
                    {detailData?.user?.name || "Mailbox details"}
                  </h2>
                  <p className="text-[12.5px] text-[var(--env-muted)] truncate">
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
              <div className="text-[13px] text-[var(--env-muted)]">Loading mailbox details...</div>
            ) : detailData?.user ? (
              <>
                <form onSubmit={handleSaveUserDetail} className="space-y-3 rounded-2xl border border-[var(--env-card-border)] p-4">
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
                    <div className="flex flex-col justify-end text-[12px] text-[var(--env-muted)] pb-2">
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

                <div className="space-y-3 rounded-2xl border border-[var(--env-card-border)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold">Two-factor authentication</div>
                      <div className="text-[12px] text-[var(--env-muted)]">
                        {detailData.user.totp_enabled ? "Authenticator app enabled" : "Not configured"}
                      </div>
                    </div>
                    {detailData.user.totp_enabled ? (
                      detailData.user.role !== "owner" || actorRole === "owner" ? (
                        <button
                          type="button"
                          onClick={() => void handleResetTotp(detailData.user)}
                          className={btnSecondary}
                        >
                          Reset 2FA
                        </button>
                      ) : (
                        <StatusPill tone="success">On (owner)</StatusPill>
                      )
                    ) : (
                      <StatusPill tone="neutral">Off</StatusPill>
                    )}
                  </div>
                  <div className="pt-2 border-t border-[var(--env-card-border)] flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold">Password</div>
                      <div className="text-[12px] text-[var(--env-muted)]">
                        {detailData.user.must_change_password
                          ? "Change required at next sign-in"
                          : "Require a new password on next sign-in"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRequirePasswordChange(detailData.user)}
                      className={btnSecondary}
                    >
                      Require change
                    </button>
                  </div>
                </div>

                <div className="space-y-3 rounded-2xl border border-[var(--env-card-border)] p-4">
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-semibold">
                      Active sessions ({detailData.sessions.length})
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeUserSessions(detailData.user)}
                      className={btnSecondary}
                    >
                      Sign out everywhere
                    </button>
                  </div>
                  {detailData.sessions.length === 0 ? (
                    <div className="text-[12px] text-[var(--env-muted)]">
                      No active web sessions.
                    </div>
                  ) : (
                    <ul className="space-y-2 max-h-40 overflow-y-auto">
                      {detailData.sessions.map((s) => (
                        <li
                          key={s.id}
                          className="text-[12px] rounded-xl bg-[var(--sl-muted)] px-3 py-2"
                        >
                          <div className="truncate font-medium">{s.user_agent || "Unknown device"}</div>
                          <div className="text-[var(--env-muted)]">
                            {s.ip || "Unknown IP"} · Last active {relDate(s.last_seen_at)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-2 rounded-2xl border border-[var(--env-card-border)] p-4">
                  <div className="text-[13px] font-semibold">
                    Aliases & shared inboxes ({detailData.aliases.length})
                  </div>
                  {detailData.aliases.length === 0 ? (
                    <div className="text-[12px] text-[var(--env-muted)]">
                      Not a member of any aliases or shared inboxes.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {detailData.aliases.map((al) => (
                        <span
                          key={al.id}
                          className="px-2.5 py-1 rounded-full text-[12px] bg-[var(--sl-muted)] "
                        >
                          {al.address} ({al.type})
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {detailData.user.id !== actorId && (
                  <div className="rounded-2xl border border-[var(--env-danger)]/30 bg-[var(--env-danger)]/5 p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--env-danger)]">Remove user</div>
                      <div className="text-[12px] text-[var(--env-muted)]">
                        Forward mail, convert to a shared mailbox, move mail, or delete.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openOffboard(detailData.user)}
                      className="h-9 px-3 rounded-full text-[12.5px] font-semibold bg-[var(--env-danger-solid)] text-white hover:opacity-90 shrink-0 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      <AdminDelegationsPanel />
    </div>
  );

  const domainsPage = (
    <div className="space-y-5">
      <PageHeader
        title="Domains"
        subtitle="Put your email on your own domain. We check the DNS records for you and add them automatically at most providers."
      />

      <div className={`${card} px-5 pt-5 pb-4`}>
        <h2 className="text-[15px] font-semibold">
          {domains.length === 0 ? "Which domain should your email use?" : "Add another domain"}
        </h2>
        <div className="mt-3">
          <DomainAddForm onAdd={handleAddDomain} />
        </div>
        {domains.length === 0 && (
          <ul className="mt-4 pt-4 border-t border-[var(--env-border-subtle)] grid sm:grid-cols-3 gap-4">
            {[
              [Globe, "Add your domain", "Type it above. Your website keeps working as it is."],
              [ShieldCheck, "Connect it", "A few DNS records. At most providers we add them for you in one click."],
              [Mail, "Create mailboxes", "As soon as the records are in, you@yourcompany.com is ready to use."],
            ].map(([Icon, title, text]) => {
              const I = Icon as React.ElementType;
              return (
                <li key={title as string} className="flex items-start gap-3">
                  <span className="h-8 w-8 shrink-0 rounded-xl bg-[var(--sl-muted)] grid place-items-center">
                    <I className="h-4 w-4 text-[var(--env-muted)]" strokeWidth={1.75} />
                  </span>
                  <div>
                    <p className="text-[13px] font-medium">{title as string}</p>
                    <p className="mt-0.5 text-[12.5px] leading-[1.45] text-[var(--env-muted)]">{text as string}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {domains.length > 0 && (
        domains.map((d) => {
          const open = openDomainId === d.id;
          return (
            <div key={d.id} className={card}>
              <button
                type="button"
                onClick={() => setOpenDomainId(open ? "" : d.id)}
                className="w-full px-5 py-4 flex flex-wrap items-center gap-3 text-left cursor-pointer"
              >
                <span className="h-9 w-9 rounded-xl bg-[var(--sl-muted)] grid place-items-center">
                  <Globe className="h-4 w-4 text-[var(--env-muted)]" strokeWidth={1.75} />
                </span>
                <span className="text-[14px] font-medium flex-1 min-w-[140px]">{d.name}</span>
                {d.verified ? <StatusPill tone="success">Receiving mail</StatusPill> : <StatusPill tone="warning">DNS records needed</StatusPill>}
                {sendingPill(d)}
                <ChevronRight className={`h-4 w-4 text-[var(--env-muted)] transition ${open ? "rotate-90" : ""}`} />
              </button>
              {open && (
                <div className="px-5 pb-5 space-y-5 border-t border-[var(--env-border-subtle)] pt-5">
                  <DnsSetupCard
                    domain={d}
                    verifyResult={verifyResults[d.id]}
                    verifying={verifyingId === d.id}
                    onVerify={() => handleVerifyDomain(d.id)}
                    onVerified={loadAll}
                    onCreateMailbox={() => {
                      setNewDomainId(d.id);
                      setTab("users");
                      setPanel("new");
                    }}
                    hideTitle
                  />
                  <div className="grid sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--env-border-subtle)]">
                    <div>
                      <label className={labelCls}>Catch-all</label>
                      <ZinqSelect
                        aria-label="Catch-all mailbox"
                        size="field"
                        value={d.catch_all_user_id || ""}
                        onChange={(v) => handleSetCatchAll(d.id, v)}
                        options={[
                          { value: "", label: "Off", description: "Unknown addresses bounce" },
                          ...users.map((u) => ({
                            value: u.id,
                            label: u.email,
                            description: "Gets mail for unknown addresses",
                          })),
                        ]}
                      />
                    </div>
                    <div className="flex items-end justify-end">
                      <button
                        type="button"
                        onClick={() => handleDeleteDomain(d.id, d.name)}
                        className="inline-flex items-center gap-1.5 h-10 px-3 rounded-full text-[13px] font-semibold text-[var(--env-danger)] hover:bg-[var(--env-danger)]/10 transition cursor-pointer"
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

      <AdminAddressRequests onApproved={() => void loadAll()} />

      {showAliasForm && (
        <form onSubmit={handleCreateAlias} className={`${card} p-5 space-y-4`}>
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">New shared address</h2>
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
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                  aliasType === t.id
                    ? "border-[var(--env-accent)] bg-[var(--env-accent-soft)] "
                    : "border-[var(--env-card-border)] hover:border-[var(--env-muted)]"
                }`}
              >
                <t.icon className={`h-4 w-4 ${aliasType === t.id ? "text-[var(--env-accent-ink)]" : "text-[var(--env-muted)]"}`} strokeWidth={1.75} />
                <div className="mt-2 text-[13.5px] font-semibold">{t.title}</div>
                <div className="text-[12.5px] text-[var(--env-muted)]">{t.text}</div>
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
                  size="field"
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
          <ul className="divide-y divide-[var(--env-border-subtle)]">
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
                    <span className="h-9 w-9 rounded-xl bg-[var(--sl-muted)] grid place-items-center shrink-0">
                      <t.icon className="h-4 w-4 text-[var(--env-muted)]" strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13.5px] font-medium">{a.address}</span>
                        <StatusPill tone="neutral">{t.title}</StatusPill>
                        {a.type === "shared" && a.stats && (
                          <span className="text-[12px] text-[var(--env-muted)]">
                            {a.stats.openCount} open
                            {a.stats.unassignedCount > 0 ? ` · ${a.stats.unassignedCount} unassigned` : ""}
                          </span>
                        )}
                      </div>
                      <div className="text-[12.5px] text-[var(--env-muted)] truncate">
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
                    <button type="button" onClick={() => handleDeleteAlias(a)} className={`${iconBtn} hover:!text-[var(--env-danger)] hover:!bg-[var(--env-danger)]/10`} title="Remove">
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </div>

                  {isEditing && (
                    <form onSubmit={(e) => handleUpdateAlias(e, a)} className="mt-3 pl-12 space-y-3">
                      {users.length > 0 && (
                        <div>
                          <div className="text-[12px] font-medium text-[var(--env-muted)] mb-1.5">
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
                                      ? "border-[var(--env-accent)] bg-[var(--env-accent-soft)] text-[var(--env-accent-ink)] font-medium"
                                      : "border-[var(--env-card-border)] text-[var(--env-muted)] hover:border-[var(--env-muted)]"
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
                        <div className="space-y-4 pt-2 border-t border-[var(--env-border-subtle)]">
                          {Array.from(selectedTargets).length > 0 && (
                            <div>
                              <div className={labelCls}>Read &amp; send-as delegation</div>
                              <p className="text-[12px] text-[var(--env-muted)] mb-2">
                                Choose who may read this shared mailbox and who may send as {a.address}.
                              </p>
                              <div className="space-y-1.5">
                                {Array.from(selectedTargets).map((email) => {
                                  const role = editMemberRoles[email] || "member";
                                  const canSendAs = role !== "readonly";
                                  const isManager = role === "manager";
                                  return (
                                    <div
                                      key={email}
                                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--sl-muted)] px-3 py-2"
                                    >
                                      <span className="text-[12.5px] font-medium truncate">{email}</span>
                                      <div className="flex items-center gap-4 text-[12px]">
                                        <label className="inline-flex items-center gap-1.5 text-[var(--env-muted)] cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked
                                            onChange={() => toggleEditTarget(email)}
                                            className="rounded accent-[var(--env-accent)]"
                                          />
                                          Read
                                        </label>
                                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={canSendAs}
                                            onChange={(e) =>
                                              setEditMemberRoles((prev) => ({
                                                ...prev,
                                                [email]: e.target.checked ? "member" : "readonly",
                                              }))
                                            }
                                            className="rounded accent-[var(--env-accent)]"
                                          />
                                          Send as
                                        </label>
                                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={isManager}
                                            onChange={(e) =>
                                              setEditMemberRoles((prev) => ({
                                                ...prev,
                                                [email]: e.target.checked ? "manager" : "member",
                                              }))
                                            }
                                            className="rounded accent-[var(--env-accent)]"
                                          />
                                          Manager
                                        </label>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="grid sm:grid-cols-2 gap-3">
                            <div>
                              <label className={labelCls}>Default assignee for new mail</label>
                              <ZinqSelect
                                aria-label="Default assignee"
                                size="field"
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
                                      // Start from real text: an empty message sends nothing.
                                      ...(e.target.checked && !prev.autoReplySubject.trim()
                                        ? { autoReplySubject: SHARED_REPLY_SUBJECT }
                                        : {}),
                                      ...(e.target.checked && !prev.autoReplyBody.trim()
                                        ? { autoReplyBody: SHARED_REPLY_BODY }
                                        : {}),
                                    }))
                                  }
                                  className="rounded border-[var(--env-card-border)] text-[var(--env-accent-ink)] focus:ring-[var(--env-accent)]"
                                />
                                <span>Auto-acknowledge incoming mail</span>
                              </label>
                            </div>
                          </div>

                          {editSharedSettings.autoReplyEnabled && (
                            <div className="space-y-2 rounded-2xl border border-[var(--env-card-border)] p-3">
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
                                  placeholder={SHARED_REPLY_SUBJECT}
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
                                  placeholder={SHARED_REPLY_BODY}
                                  className={`${inputCls} !h-auto py-2`}
                                />
                                {!editSharedSettings.autoReplyBody.trim() && (
                                  <p className="mt-1 text-[12px] text-[var(--env-muted)]">The message is empty, so no replies are sent.</p>
                                )}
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
                        <div className="pt-2 border-t border-[var(--env-border-subtle)]">
                          <label className={labelCls}>Who can email this group</label>
                          <ZinqSelect
                            aria-label="Who can email this group"
                            size="field"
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
      <form onSubmit={handleSaveOrg} className={`${card} divide-y divide-[var(--env-border-subtle)]`}>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Organisation name</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">Shown to your team and on invoices.</div>
          </div>
          <div className="md:col-span-2">
            <input required value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Your company" className={`${inputCls} max-w-md`} />
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Storage per mailbox</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">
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
            <span className="text-[13px] text-[var(--env-muted)] whitespace-nowrap">GB per mailbox</span>
          </div>
          <label className="md:col-start-2 md:col-span-2 flex items-center gap-2 text-[13px] cursor-pointer">
            <input
              type="checkbox"
              checked={applyQuotaToAll}
              onChange={(e) => setApplyQuotaToAll(e.target.checked)}
              className="h-4 w-4 accent-[var(--env-accent)]"
            />
            Also apply to the {users.length} existing mailbox{users.length === 1 ? "" : "es"}
          </label>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Webmail address</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">Where your team signs in.</div>
          </div>
          <div className="md:col-span-2 text-[13px] flex items-center">{typeof window !== "undefined" ? window.location.host : ""}</div>
        </div>
        <div className="p-4 flex justify-end bg-[var(--sl-muted)] rounded-b-[14px]">
          <button type="submit" className={btnPrimary}>
            Save changes
          </button>
        </div>
      </form>

      <form onSubmit={handleSaveMailPolicy} className={`${card} divide-y divide-[var(--env-border-subtle)]`}>
        <div className="p-5">
          <div className="text-[15px] font-semibold">Organisation mail policies</div>
          <div className="text-[12.5px] text-[var(--env-muted)]">
            Enforced across every mailbox in your organisation.
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Org-wide signature or footer</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">
              One HTML block appended to all outgoing mail from your organisation. Users cannot remove it.
            </div>
            <label className="mt-3 inline-flex items-center gap-2 text-[13px] font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={policyDisclaimerEnabled}
                onChange={(e) => setPolicyDisclaimerEnabled(e.target.checked)}
                className="rounded border-[var(--env-card-border)] text-[var(--env-accent-ink)] focus:ring-[var(--env-accent)]"
              />
              Enable footer on outgoing mail
            </label>
          </div>
          <div className="md:col-span-2 space-y-3">
            <textarea
              rows={3}
              value={policyDisclaimer}
              onChange={(e) => setPolicyDisclaimer(e.target.value)}
              placeholder="<p>Confidentiality notice: This email is intended only for the named recipient.</p>"
              className={`${inputCls} !h-auto py-2 max-w-xl font-mono text-[12.5px]`}
            />
            {policyDisclaimer.trim() && (
              <div className="max-w-xl rounded-xl border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] p-3">
                <div className="text-[12px] font-medium text-[var(--env-muted)] mb-1.5">
                  Preview {policyDisclaimerEnabled ? "(active)" : "(turned off)"}
                </div>
                <iframe
                  title="Disclaimer preview"
                  sandbox=""
                  srcDoc={`<body style="margin:0;font:12.5px system-ui,sans-serif;color:#5A6370">${policyDisclaimer}</body>`}
                  className="h-24 w-full border-0 border-t border-[var(--env-card-border)] bg-white pt-2"
                />
              </div>
            )}
          </div>
        </div>
        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">Blocked attachment types</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">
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
            <div className="text-[12.5px] text-[var(--env-muted)]">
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
            <div className="text-[12.5px] text-[var(--env-muted)]">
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
        <div className="p-4 flex justify-end bg-[var(--sl-muted)] rounded-b-[14px]">
          <button type="submit" disabled={savingPolicy} className={btnPrimary}>
            {savingPolicy ? "Saving..." : "Save mail policies"}
          </button>
        </div>
      </form>

      <div className={`${card} divide-y divide-[var(--env-border-subtle)]`}>
        <CompanyBrandingCard
          branding={branding}
          saving={savingBranding}
          onSave={(patch) => void saveBranding(patch)}
          onProblem={notify}
          onSeePlans={isCloud && actorRole === "owner" ? () => setTab("billing") : undefined}
        />

        <CompanySignatureCard
          onNotify={notify}
          onSeePlans={isCloud && actorRole === "owner" ? () => setTab("billing") : undefined}
          logoVersion={`${branding.accent}:${branding.logoDataUrl.length}:${branding.logoDataUrl.slice(-24)}`}
        />

        <div className="p-5 grid md:grid-cols-3 gap-4">
          <div>
            <div className="text-[14px] font-semibold">BIMI SVG logo</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">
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
              <div className="rounded-xl bg-[var(--sl-muted)] border border-[var(--env-card-border)] p-3 text-[12px] space-y-1">
                <div className="font-semibold text-[var(--env-muted)]">
                  Add this TXT record to your DNS for {primaryDomain}:
                </div>
                <div className="font-mono break-all">
                  <span className="text-[var(--env-accent-ink)]">default._bimi.{primaryDomain}</span>
                  {" → "}
                  {`v=BIMI1; l=${typeof window !== "undefined" ? window.location.origin : "https://app.zinqmail.com"}/api/bimi/logo.svg?domain=${primaryDomain};`}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {actorRole === "owner" && <AdminDeleteOrgCard />}
    </div>
  );

  const quarantinePage = (
    <div className="space-y-5">
      <PageHeader
        title="Spam & virus quarantine"
        subtitle="Messages held for your organisation. Admins see headers only, never the message body. Released mail is virus-scanned before delivery."
      />
      <div className={card}>
        {quarantineItems.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="Quarantine is empty"
            text="No messages are currently held for your organisation."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-[12px] font-medium text-[var(--env-muted)] border-b border-[var(--env-card-border)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-3 py-3 font-semibold">Sender</th>
                  <th className="px-3 py-3 font-semibold">Recipient</th>
                  <th className="px-3 py-3 font-semibold">Subject</th>
                  <th className="px-3 py-3 font-semibold">Reason</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--env-border-subtle)]">
                {quarantineItems.map((q) => (
                  <tr key={q.id} className="hover:bg-[var(--env-row-hover)]">
                    <td className="px-4 py-3 whitespace-nowrap text-[12.5px] text-[var(--env-muted)]">
                      {relDate(q.created_at)}
                    </td>
                    <td className="px-3 py-3 truncate max-w-[180px]">{q.sender_email}</td>
                    <td className="px-3 py-3 truncate max-w-[180px]">{q.recipient_email}</td>
                    <td className="px-3 py-3 font-medium truncate max-w-[220px]">{q.subject}</td>
                    <td className="px-3 py-3">
                      <StatusPill tone={q.kind === "virus" ? "danger" : "warning"}>
                        {q.reason}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => void handleReleaseQuarantine(q.id)}
                        className="text-[12.5px] font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                      >
                        Release
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteQuarantine(q.id)}
                        className="text-[12.5px] font-medium text-[var(--env-danger)] hover:underline cursor-pointer"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );

  const pageIntro: Partial<Record<Tab, { title: string; subtitle: string }>> = {
    usage: { title: "Usage", subtitle: "Who sends, who receives and which mailboxes are running out of space." },
    import: { title: "Import mail", subtitle: "Copy existing email into Zinq from Gmail, Microsoft 365, Zoho or any IMAP server, or upload an .mbox file. Imports resume if they stop." },
    deliverability: { title: "Deliverability & Queue", subtitle: "Outbound delivery health, DNS authentication status, and retry queue for your organisation." },
    logs: { title: "Message trace & audit log", subtitle: "Trace inbound and outbound mail delivery, and review every admin change in your organisation." },
    billing: { title: "Plan & billing", subtitle: "One flat price for the whole organisation, however many people you add." },
    enterprise: { title: "Security & compliance", subtitle: "Two-factor rules, allowed networks and the security log, plus single sign-on and retention for teams with stricter rules." },
  };

  /* ---------- shell ---------- */

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }}
      className="min-h-screen flex"
    >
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
          <img src="/zinq-logo.svg" alt="Zinq Mail" className="h-[22px] w-auto dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/zinq-logo-dark.svg" alt="Zinq Mail" className="h-[22px] w-auto hidden dark:block" />
        </div>

        <div
          style={{
            backgroundColor: "var(--env-card-bg)",
            boxShadow: "var(--sl-shadow-soft)",
          }}
          className="mx-3 mb-3 flex items-center gap-2.5 p-2.5 rounded-2xl"
        >
          {orgLogoUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={orgLogoUrl} alt={orgDisplayName} className="w-8 h-8 shrink-0 rounded-lg object-contain bg-white p-0.5" />
            </>
          ) : (
            <span
              style={{ backgroundColor: "var(--env-accent)", color: "var(--env-on-accent)" }}
              className="w-8 h-8 shrink-0 rounded-lg grid place-items-center font-semibold text-[13px]"
            >
              {orgDisplayName.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[13px] font-semibold truncate">{orgDisplayName}</div>
            <div className="text-[12px] text-[var(--env-sidebar-muted)] truncate">
              {usage ? `${usage.plan.name} plan` : primaryDomain}
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 space-y-4">
          {navGroups.map((g, i) => (
            <div key={i}>
              {g.label && <div className="px-2.5 pb-1 text-[12px] font-medium text-[var(--env-sidebar-muted)]">{g.label}</div>}
              <div className="space-y-0.5">
                {g.items.map(([key, label, Icon, badge]) => {
                  const active = tab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTab(key)}
                      style={active ? { backgroundColor: "var(--env-card-bg)", boxShadow: "var(--sl-shadow-soft)" } : undefined}
                      className={`relative w-full h-9 px-3 rounded-full flex items-center gap-2.5 text-[13px] transition duration-200 cursor-pointer ${
                        active ? "font-medium text-[var(--env-accent-ink)]" : "text-[var(--env-sidebar-muted)] hover:bg-[var(--env-sidebar-hover)] hover:text-[var(--env-sidebar-fg)]"
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${active ? "text-[var(--env-accent-ink)]" : "opacity-75"}`} strokeWidth={1.75} />
                      <span className="flex-1 text-left">{label}</span>
                      {badge === "!" ? (
                        <span className="h-2 w-2 rounded-full bg-[var(--env-warning)]" title="Needs attention" />
                      ) : (
                        badge && <span className="text-[12px] tabular-nums text-[var(--env-sidebar-muted)]">{badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 space-y-0.5">
          {isPlatformAdmin && (
            <Link href="/superadmin" className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[13px] text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] transition">
              <ShieldCheck className="h-4 w-4 text-[var(--env-accent-ink)]" strokeWidth={1.75} />
              <span className="flex-1">Platform admin</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--env-sidebar-muted)]" />
            </Link>
          )}
          <Link href="/" className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[13px] text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] transition">
            <Mail className="h-4 w-4 text-[var(--env-sidebar-muted)]" strokeWidth={1.75} />
            <span className="flex-1">Open webmail</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--env-sidebar-muted)]" />
          </Link>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={{ backgroundColor: "var(--env-canvas-bg)" }}
          className="h-14 shrink-0 sticky top-0 z-20 px-4 lg:pl-2 lg:pr-5 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 text-[13px] min-w-0">
            <span className="text-[var(--env-muted)] truncate">{orgDisplayName}</span>
            <ChevronRight className="h-3.5 w-3.5 text-[var(--env-muted)]" />
            <span className="font-medium truncate">{activeLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            {domains.some((d) => !d.verified) && tab !== "domains" && (
              <button type="button" onClick={() => setTab("domains")} className="hidden sm:inline-flex cursor-pointer">
                <StatusPill tone="warning">A domain needs DNS</StatusPill>
              </button>
            )}
            <Link href="/" className="lg:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-[var(--env-card-border)] text-[13px] font-medium">
              <Send className="h-3.5 w-3.5" /> Mail
            </Link>
            {me && (
              <AccountMenu
                user={me.user}
                photoUrl={me.userAvatarUrl}
                planLabel={me.planLabel}
                edition={me.edition}
                open={accountMenuOpen}
                onOpenChange={setAccountMenuOpen}
                onOpenDomains={() => setTab("domains")}
              />
            )}
          </div>
        </header>

        <div className="lg:hidden overflow-x-auto">
          <div className="flex gap-1 px-3 pb-2.5 w-max">
            {allItems.map(([key, label]) => (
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
        </div>

        <main
          style={{ backgroundColor: "var(--env-card-bg)", boxShadow: "var(--sl-shadow-soft)" }}
          className="flex-1 mx-2 mb-2 sm:mx-3 sm:mb-3 lg:ml-0 min-w-0 rounded-3xl px-4 py-5 sm:px-5 lg:px-6 lg:py-6"
        >
          <div className="zinq-console zinq-surface-enter max-w-6xl mx-auto" key={tab}>
            {tab === "overview" && overview}
            {tab === "users" && mailboxes}
            {tab === "domains" && domainsPage}
            {tab === "aliases" && aliasesPage}
            {tab === "quarantine" && quarantinePage}
            {tab === "org" && settingsPage}
            {(tab === "usage" || tab === "import" || tab === "deliverability" || tab === "logs" || tab === "billing" || tab === "enterprise") && (
              <div className="space-y-5">
                <PageHeader title={pageIntro[tab]!.title} subtitle={pageIntro[tab]!.subtitle} />
                {tab === "usage" && <UsageReportPanel onSeePlans={isCloud && actorRole === "owner" ? () => setTab("billing") : undefined} />}
                {tab === "import" && <MigrationPanel users={users} domains={domains} onNotify={notify} />}
                {tab === "deliverability" && <DeliverabilityPanel />}
                {tab === "logs" && <LogsTracePanel />}
                {tab === "billing" && <BillingPanel onNotify={notify} onPlanChanged={() => void loadAll()} />}
                {tab === "enterprise" && <OrgSecurityPanel onNotify={notify} />}
                {tab === "enterprise" && <EnterprisePanel onNotify={notify} edition={edition} onSeePlans={() => setTab("billing")} />}
              </div>
            )}
          </div>
        </main>
      </div>

      {offboardUser && (
        <div
          className="zinq-modal fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setOffboardUser(null)}
        >
          <form
            onSubmit={handleOffboardSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-6 space-y-4 shadow-[var(--sl-shadow-float)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold">Remove {offboardUser.name}</h2>
                <p className="text-[12.5px] text-[var(--env-muted)]">
                  {offboardUser.email} will be signed out of all devices and app passwords immediately.
                </p>
              </div>
              <button type="button" className={iconBtn} onClick={() => setOffboardUser(null)} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-[13px]">
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[var(--env-card-border)] cursor-pointer">
                <input
                  type="radio"
                  name="offboardMode"
                  checked={offboardMode === "forward"}
                  onChange={() => setOffboardMode("forward")}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="font-medium">Forward new mail to someone</div>
                  <div className="text-[12px] text-[var(--env-muted)]">
                    Turns {offboardUser.email} into a forwarding address.
                  </div>
                </div>
              </label>

              {offboardMode === "forward" && (
                <div className="pl-6">
                  <input
                    type="email"
                    required
                    value={offboardForwardTo}
                    onChange={(e) => setOffboardForwardTo(e.target.value)}
                    placeholder="colleague@company.com"
                    className={inputCls}
                  />
                </div>
              )}

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[var(--env-card-border)] cursor-pointer">
                <input
                  type="radio"
                  name="offboardMode"
                  checked={offboardMode === "shared"}
                  onChange={() => setOffboardMode("shared")}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="font-medium">Turn into a shared mailbox</div>
                  <div className="text-[12px] text-[var(--env-muted)]">
                    Keeps existing mail and lets selected team members read and reply.
                  </div>
                </div>
              </label>

              {offboardMode === "shared" && (
                <div className="pl-6 space-y-1 max-h-32 overflow-y-auto">
                  {users
                    .filter((x) => x.id !== offboardUser.id && x.status === "active")
                    .map((x) => (
                      <label key={x.id} className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={offboardSharedIds.includes(x.id)}
                          onChange={(e) =>
                            setOffboardSharedIds((prev) =>
                              e.target.checked ? [...prev, x.id] : prev.filter((id) => id !== x.id)
                            )
                          }
                        />
                        {x.name} ({x.email})
                      </label>
                    ))}
                </div>
              )}

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[var(--env-card-border)] cursor-pointer">
                <input
                  type="radio"
                  name="offboardMode"
                  checked={offboardMode === "move"}
                  onChange={() => setOffboardMode("move")}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="font-medium">Move mail to another user</div>
                  <div className="text-[12px] text-[var(--env-muted)]">
                    Transfers all existing messages to another mailbox.
                  </div>
                </div>
              </label>

              {offboardMode === "move" && (
                <div className="pl-6">
                  <ZinqSelect
                    aria-label="Destination mailbox"
                    size="field"
                    value={offboardTargetUserId}
                    onChange={setOffboardTargetUserId}
                    options={users
                      .filter((x) => x.id !== offboardUser.id && x.status === "active")
                      .map((x) => ({ value: x.id, label: x.name || x.email, description: x.name ? x.email : undefined }))}
                  />
                </div>
              )}

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[var(--env-card-border)] cursor-pointer">
                <input
                  type="radio"
                  name="offboardMode"
                  checked={offboardMode === "delete"}
                  onChange={() => setOffboardMode("delete")}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="font-medium text-[var(--env-danger)]">Delete mailbox and mail</div>
                  <div className="text-[12px] text-[var(--env-muted)]">
                    Permanently removes this user and their messages.
                  </div>
                </div>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={btnSecondary} onClick={() => setOffboardUser(null)}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={offboardBusy}
                className="h-9 px-3.5 rounded-full bg-[var(--env-danger-solid)] hover:bg-[var(--env-danger-solid-hover)] text-white text-[13px] font-medium transition cursor-pointer disabled:opacity-50"
              >
                {offboardBusy ? "Removing..." : "Remove user"}
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div role="status" className="zinq-toast fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 h-11 rounded-2xl bg-[var(--env-toast-bg)] text-[var(--env-toast-fg)] text-[13px] font-medium shadow-lg">
          <CheckCircle2 className="h-4 w-4 text-[var(--env-accent-ink)]" />
          {toast}
        </div>
      )}
    </div>
  );
}
