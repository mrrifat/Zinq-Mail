"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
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
} from "lucide-react";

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

interface DomainRow {
  id: string;
  name: string;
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
  const [tab, setTab] = useState<"users" | "domains" | "aliases" | "org">(
    "users"
  );
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [stats, setStats] = useState<OrgStats | null>(null);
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

  // Add domain
  const [newDomainName, setNewDomainName] = useState("");

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  const loadAll = useCallback(async () => {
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
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadAll(), 0);
    return () => clearTimeout(t);
  }, [loadAll]);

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
          className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
        >
          Back to Webmail
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      <header className="border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold">{org?.name || "Organisation"}</h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Zinq Mail Admin Console · {stats?.userCount || 0} mailboxes ·{" "}
              {formatBytes(stats?.totalStorageBytes || 0)} used
            </p>
          </div>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Webmail
        </Link>
      </header>

      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["users", "Mailboxes", Users],
              ["domains", "Domains & Catch-All", Globe],
              ["aliases", "Aliases, Groups & Shared Inboxes", GitBranch],
              ["org", "Organisation", Settings],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition cursor-pointer ${
                tab === key
                  ? "bg-blue-600 text-white shadow-sm"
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
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">
                  Create Mailbox (Unlimited Seats)
                </h2>
                <button
                  type="button"
                  onClick={() => setShowBulk(!showBulk)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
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
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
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
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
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
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                Add Domain
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-zinc-800">
              {domains.map((d) => (
                <div
                  key={d.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <span className="font-bold text-sm">{d.name}</span>
                    <span
                      className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        d.verified
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                          : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400"
                      }`}
                    >
                      {d.verified ? "Verified" : "Pending DNS"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Catch-all:</span>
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
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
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
                      <span className="ml-2 px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[10px] font-semibold uppercase">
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
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              Save Organisation
            </button>
          </form>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-5 left-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
