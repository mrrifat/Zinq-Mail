"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  Globe,
  GitBranch,
  Settings,
  ArrowLeft,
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
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import { DnsSetupCard } from "./DnsSetupCard";
import { MigrationPanel } from "./MigrationPanel";
import { EnterprisePanel } from "./EnterprisePanel";
import { BillingPanel } from "./BillingPanel";

interface OrgInfo {
  id: string;
  name: string;
  slug: string;
  default_quota_bytes: number;
}

interface OrgStats {
  userCount: number;
  activeCount: number;
  totalStorageBytes: number;
}

interface MemberRow {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  storage_quota_bytes: number;
  storage_used_bytes: number;
}

interface DomainRow extends DomainSummary {
  verified: boolean;
  catch_all_user_id: string | null;
}

interface AliasRow {
  id: string;
  domain_id: string;
  address: string;
  type: "alias" | "group" | "shared";
  targets: string[];
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function AdminConsole() {
  const [tab, setTab] = useState<
    "users" | "domains" | "aliases" | "import" | "enterprise" | "org" | "billing"
  >(() =>
    typeof window !== "undefined" && window.location.search.includes("billing=")
      ? "billing"
      : "users"
  );
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [stats, setStats] = useState<OrgStats | null>(null);
  const [edition, setEdition] = useState<string>("community");
  const [usage, setUsage] = useState<{
    plan: { name: string; yearlyPriceUsd: number };
    mailboxCount: number;
    maxMailboxes: number;
    mailboxUsagePct: number;
    nearBandLimit: boolean;
    pooledUsedBytes: number;
    pooledQuotaBytes: number;
    billingStatus: string;
  } | null>(null);
  const [users, setUsers] = useState<MemberRow[]>([]);
  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [aliases, setAliases] = useState<AliasRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Create user form
  const [newName, setNewName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newDomainId, setNewDomainId] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"member" | "admin" | "owner">(
    "member"
  );

  // CSV bulk import
  const [showBulk, setShowBulk] = useState(false);
  const [csvText, setCsvText] = useState(
    "name,username,password,role\nSarah Khan,sarah,changeme123,member"
  );

  // Create alias form
  const [aliasLocal, setAliasLocal] = useState("");
  const [aliasDomainId, setAliasDomainId] = useState("");
  const [aliasType, setAliasType] = useState<"alias" | "group" | "shared">(
    "shared"
  );
  const [aliasTargets, setAliasTargets] = useState("");

  // Org settings form
  const [orgName, setOrgName] = useState("");
  const [defaultQuotaMb, setDefaultQuotaMb] = useState(5120);

  // Add domain & verify
  const [newDomainName, setNewDomainName] = useState("");
  const [verifyingId, setVerifyingId] = useState("");
  const [verifyResults, setVerifyResults] = useState<
    Record<
      string,
      {
        verified: boolean;
        checks?: Record<
          "mx" | "spf" | "dkim" | "dmarc",
          { ok: boolean; records: string[]; error?: string }
        >;
      }
    >
  >({});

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

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function loadAll() {
    setError("");
    try {
      const [orgRes, usersRes, domRes, aliasRes] = await Promise.all([
        fetch("/api/admin/org"),
        fetch("/api/admin/users"),
        fetch("/api/domains"),
        fetch("/api/admin/aliases"),
      ]);

      if (orgRes.status === 401 || orgRes.status === 403) {
        setError("Administrator access required.");
        setLoading(false);
        return;
      }

      const [orgData, usersData, domData, aliasData] = await Promise.all([
        orgRes.json(),
        usersRes.json(),
        domRes.json(),
        aliasRes.json(),
      ]);

      setOrg(orgData.org || null);
      setStats(orgData.stats || null);
      if (orgData.edition) setEdition(orgData.edition);
      if (orgData.usage) setUsage(orgData.usage);
      if (orgData.org) {
        setOrgName(orgData.org.name);
        setDefaultQuotaMb(
          Math.round((orgData.org.default_quota_bytes || 5368709120) / (1024 * 1024))
        );
      }
      setUsers(usersData.users || []);
      const doms = domData.domains || [];
      setDomains(doms);
      if (doms[0]) {
        setNewDomainId((prev) => prev || doms[0].id);
        setAliasDomainId((prev) => prev || doms[0].id);
      }
      setAliases(aliasData.aliases || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadAll(), 0);
    return () => clearTimeout(t);
  }, []);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName,
        username: newUsername,
        domainId: newDomainId || domains[0]?.id,
        password: newPassword,
        role: newRole,
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Failed to create mailbox");
    setNewName("");
    setNewUsername("");
    setNewPassword("");
    notify(`Created ${data.user.email}`);
    void loadAll();
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/users/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        domainId: newDomainId || domains[0]?.id,
        csv: csvText,
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Bulk import failed");
    notify(
      `Imported ${data.created?.length || 0} mailboxes (${data.skipped?.length || 0} skipped)`
    );
    setShowBulk(false);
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
    if (!res.ok) return notify(data.error || "Failed to update status");
    notify(`${u.email} is now ${next}`);
    void loadAll();
  }

  async function handleResetPassword(u: MemberRow) {
    const pwd = window.prompt(`Enter new password (min 8 chars) for ${u.email}:`);
    if (!pwd) return;
    const res = await fetch(`/api/admin/users/${u.id}/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: pwd }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Reset failed");
    notify(`Password reset for ${u.email}`);
  }

  async function handleDeleteUser(u: MemberRow) {
    if (!window.confirm(`Delete mailbox ${u.email} and all its emails?`)) return;
    const res = await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Delete failed");
    notify(`Deleted ${u.email}`);
    void loadAll();
  }

  async function handleCreateAlias(e: React.FormEvent) {
    e.preventDefault();
    const targets = aliasTargets
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch("/api/admin/aliases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        localPart: aliasLocal,
        domainId: aliasDomainId || domains[0]?.id,
        type: aliasType,
        targets,
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Failed to create routing");
    setAliasLocal("");
    setAliasTargets("");
    notify(`Created ${data.alias.address}`);
    void loadAll();
  }

  async function handleDeleteAlias(id: string) {
    const res = await fetch(`/api/admin/aliases/${id}`, { method: "DELETE" });
    if (res.ok) {
      notify("Routing rule removed");
      void loadAll();
    }
  }

  async function handleDeleteDomain(id: string, name: string) {
    if (!window.confirm(`Remove ${name}? Mail to this domain will stop being accepted.`)) return;
    const res = await fetch(`/api/domains/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return notify(data.error || "Could not remove domain");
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
    if (!res.ok) return notify(data.error || "Failed to add domain");
    setNewDomainName("");
    notify(`Added domain ${data.domain.name}`);
    void loadAll();
  }

  async function handleSetCatchAll(domainId: string, userId: string) {
    const res = await fetch(`/api/domains/${domainId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catchAllUserId: userId || null }),
    });
    if (res.ok) {
      notify("Catch-all updated");
      void loadAll();
    }
  }

  async function handleSaveOrg(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/org", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: orgName, defaultQuotaMb }),
    });
    if (res.ok) {
      notify("Organisation settings saved");
      void loadAll();
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-zinc-950 text-slate-400 text-sm">
        Loading Admin Console...
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-zinc-950 p-6 text-center space-y-4">
        <p className="text-sm font-semibold text-red-500">{error}</p>
        <Link
          href="/"
          className="px-4 py-2 rounded-xl btn-zinq-primary text-xs font-semibold"
        >
          Back to Webmail
        </Link>
      </div>
    );
  }

  const primaryDomain = domains[0]?.name || "zinq.local";
  const navItems = (
    [
      ["users", "Mailboxes", Users, String(stats?.userCount || 0)],
      ["domains", "Domains & DNS", Globe, String(domains.length)],
      ["aliases", "Aliases & Groups", GitBranch, String(aliases.length)],
      ["import", "Import Mail", CloudDownload, ""],
      ["billing", "Plan & Billing", CreditCard, ""],
      ["enterprise", "Enterprise", ShieldCheck, ""],
      ["org", "Organisation", Settings, ""],
    ] as const
  ).filter(([key]) => key !== "billing" || edition === "cloud");

  const activeLabel =
    navItems.find(([key]) => key === tab)?.[1] || "Mailboxes";

  return (
    <div className="min-h-screen flex bg-[#F7F8F4] dark:bg-[#0D1014] text-[#11151B] dark:text-[#EEF1EA]">
      {/* Dark #11151B Console Sidebar (matches Zinq Console.dc.html) */}
      <aside className="hidden lg:flex w-[248px] shrink-0 flex-col gap-4 px-3.5 py-5 bg-[#11151B] text-[#EEF1EA]">
        <div className="flex items-center gap-2.5 px-1.5">
          <img src="/zinq-logo-dark.svg" alt="zinq mail" className="h-[26px] w-auto" />
          <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded border border-[#3A434F] text-[#9AA3AE]">
            console
          </span>
        </div>

        <div className="flex items-center gap-2.5 p-2.5 rounded-[10px] border border-[#262E38] bg-[#1B222B]">
          <span className="w-8 h-8 shrink-0 rounded-md bg-[#EEF1EA] text-[#11151B] grid place-items-center font-[family-name:var(--font-display)] font-bold text-sm">
            {(org?.name || "Z").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[13px] font-semibold truncate">
              {org?.name || "Organisation"}
            </div>
            <div className="font-mono text-[11px] text-[#9AA3AE] truncate">
              console.{primaryDomain}
            </div>
          </div>
        </div>

        <nav className="flex-1 flex flex-col gap-0.5">
          {navItems.map(([key, label, Icon, badge]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`h-9 px-2.5 rounded-md flex items-center gap-2.5 text-[13.5px] transition cursor-pointer ${
                  active
                    ? "bg-[#1B222B] text-[#EEF1EA] font-semibold"
                    : "text-[#9AA3AE] hover:bg-white/5 hover:text-[#EEF1EA]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? "text-[#E8693A]" : ""}`}
                />
                <span className="flex-1 text-left">{label}</span>
                {badge && (
                  <span className="font-mono text-[11px] text-[#9AA3AE]">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 rounded-[10px] border border-[#262E38] bg-[#1B222B] space-y-1">
          <div className="text-[11px] text-[#9AA3AE]">Pooled storage used</div>
          <div className="font-mono text-xs font-semibold text-[#EEF1EA]">
            {formatBytes(stats?.totalStorageBytes || 0)}
          </div>
        </div>

        <Link
          href="/"
          className="h-9 px-3 rounded-[10px] border border-[#262E38] flex items-center gap-2.5 text-[13px] text-[#EEF1EA] hover:bg-white/5 transition"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="flex-1">Open Mail</span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[#9AA3AE]" />
        </Link>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-[60px] shrink-0 border-b border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#161B21] px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 text-[13.5px] min-w-0">
            <span className="font-mono text-xs text-[#5A6370] dark:text-[#9AA3AE] truncate">
              console.{primaryDomain} /
            </span>
            <span className="font-semibold truncate">{activeLabel}</span>
          </div>

          <Link
            href="/"
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E3E6DE] dark:border-[#262E38] text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Mail
          </Link>
        </header>

        <div className="flex-1 overflow-y-auto p-6">
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Mobile Tabs */}
            <div className="flex lg:hidden flex-wrap gap-2">
              {navItems.map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition cursor-pointer ${
                    tab === key
                      ? "btn-zinq-primary"
                      : "bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

        {tab === "users" && (
          <div className="space-y-5">
            {edition === "cloud" && usage && (
              <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {usage.plan.name} Plan ({usage.billingStatus})
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    {usage.mailboxCount} of{" "}
                    {usage.maxMailboxes > 0 ? usage.maxMailboxes : "unlimited"}{" "}
                    mailboxes · {formatBytes(usage.pooledUsedBytes)} /{" "}
                    {formatBytes(usage.pooledQuotaBytes)} pooled storage
                  </div>
                </div>
                {usage.nearBandLimit && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 font-semibold">
                    {usage.mailboxUsagePct}% of band used — price locks until{" "}
                    {usage.maxMailboxes}
                  </span>
                )}
              </div>
            )}
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">
                  Create Mailbox (Unlimited Seats)
                </h2>
                <button
                  type="button"
                  onClick={() => setShowBulk(!showBulk)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-copper-700 dark:text-copper-400 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {showBulk ? "Single Form" : "Bulk Import CSV"}
                </button>
              </div>

              {showBulk ? (
                <form onSubmit={handleBulkImport} className="space-y-3">
                  <textarea
                    rows={4}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl btn-zinq-primary text-xs font-semibold cursor-pointer"
                  >
                    Import CSV Mailboxes
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={handleCreateUser}
                  className="grid sm:grid-cols-6 gap-2.5"
                >
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Full name"
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                  <input
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="username"
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                  <select
                    value={newDomainId}
                    onChange={(e) => setNewDomainId(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  >
                    {domains.map((d) => (
                      <option key={d.id} value={d.id}>
                        @{d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Password (min 6)"
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                  <select
                    value={newRole}
                    onChange={(e) =>
                      setNewRole(e.target.value as "member" | "admin" | "owner")
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                    <option value="owner">Owner</option>
                  </select>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl btn-zinq-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </button>
                </form>
              )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Mailbox</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Storage</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {u.name}
                          </div>
                          <div className="text-slate-400">{u.email}</div>
                        </td>
                        <td className="px-4 py-3 capitalize">{u.role}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              u.status === "suspended"
                                ? "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400"
                                : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {formatBytes(u.storage_used_bytes)} /{" "}
                          {formatBytes(u.storage_quota_bytes)}
                        </td>
                        <td className="px-4 py-3 text-right space-x-1">
                          <button
                            type="button"
                            onClick={() => handleResetPassword(u)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-500"
                            title="Reset password"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleSuspend(u)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-500"
                            title={
                              u.status === "suspended" ? "Activate" : "Suspend"
                            }
                          >
                            {u.status === "suspended" ? (
                              <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-red-500"
                            title="Delete mailbox"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "domains" && (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 space-y-4">
            <form onSubmit={handleAddDomain} className="flex gap-2">
              <input
                required
                value={newDomainName}
                onChange={(e) => setNewDomainName(e.target.value)}
                placeholder="company.com"
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-copper-500 text-[#11151B] text-xs font-semibold cursor-pointer"
              >
                Add Domain
              </button>
            </form>

            <div className="space-y-6 pt-2">
              {domains.map((d) => (
                <div
                  key={d.id}
                  className="pt-5 border-t border-slate-100 dark:border-zinc-800 space-y-4"
                >
                  <DnsSetupCard
                    domain={d}
                    verifyResult={verifyResults[d.id]}
                    verifying={verifyingId === d.id}
                    onVerify={() => handleVerifyDomain(d.id)}
                    onVerified={loadAll}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
                    <span className="text-slate-500">Catch-all mailbox:</span>
                    <select
                      value={d.catch_all_user_id || ""}
                      onChange={(e) => handleSetCatchAll(d.id, e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    >
                      <option value="">Disabled (reject unknown)</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.email}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleDeleteDomain(d.id, d.name)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove domain
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "aliases" && (
          <div className="space-y-5">
            <form
              onSubmit={handleCreateAlias}
              className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 grid sm:grid-cols-5 gap-2.5"
            >
              <input
                required
                value={aliasLocal}
                onChange={(e) => setAliasLocal(e.target.value)}
                placeholder="sales or support"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
              <select
                value={aliasDomainId}
                onChange={(e) => setAliasDomainId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    @{d.name}
                  </option>
                ))}
              </select>
              <select
                value={aliasType}
                onChange={(e) =>
                  setAliasType(e.target.value as "alias" | "group" | "shared")
                }
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="shared">Shared Inbox</option>
                <option value="group">Distribution Group</option>
                <option value="alias">Alias</option>
              </select>
              <input
                required
                value={aliasTargets}
                onChange={(e) => setAliasTargets(e.target.value)}
                placeholder="a@domain.com, b@domain.com"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-copper-500 text-[#11151B] text-xs font-semibold cursor-pointer"
              >
                Create Rule
              </button>
            </form>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800">
              {aliases.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No aliases, groups, or shared inboxes yet.
                </div>
              ) : (
                aliases.map((a) => (
                  <div
                    key={a.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-bold">{a.address}</span>
                      <span className="ml-2 px-2 py-0.5 rounded-full bg-copper-100 dark:bg-copper-500/15 text-copper-700 dark:text-copper-300 text-[10px] font-semibold uppercase">
                        {a.type}
                      </span>
                      <div className="text-slate-400 mt-0.5">
                        → {a.targets.join(", ")}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAlias(a.id)}
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "import" && (
          <MigrationPanel users={users} domains={domains} onNotify={notify} />
        )}

        {tab === "enterprise" && <EnterprisePanel onNotify={notify} />}
        {tab === "billing" && <BillingPanel onNotify={notify} />}

        {tab === "org" && (
          <form
            onSubmit={handleSaveOrg}
            className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 max-w-md space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Organisation Name
              </label>
              <input
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Default Mailbox Storage Quota (MB)
              </label>
              <input
                type="number"
                min={50}
                max={1000000}
                value={defaultQuotaMb}
                onChange={(e) => setDefaultQuotaMb(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl btn-zinq-primary text-xs font-semibold cursor-pointer"
            >
              Save Organisation
            </button>
          </form>
        )}
          </div>
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-5 left-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
