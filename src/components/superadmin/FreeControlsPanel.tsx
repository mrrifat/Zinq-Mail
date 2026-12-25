"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import {
  Empty,
  ErrorText,
  Section,
  StateText,
  btnDanger,
  btnPrimary,
  btnSecondary,
  cardCls,
  fmtBytes,
  fmtDate,
  inputCls,
  postJson,
} from "./ui";
import { ZinqSelect } from "@/components/ZinqSelect";

interface Block {
  id: string;
  kind: "email" | "domain" | "ip";
  value: string;
  reason: string;
  created_by: string;
  created_at: string;
}

interface DnsRecord {
  type: string;
  host: string;
  value: string;
  priority: number | null;
  purpose: string;
}

interface FreeDomainItem {
  domain: string;
  enabled: boolean;
  isDefault: boolean;
  builtIn: boolean;
  createdBy: string;
  createdAt: string;
  userCount: number;
  aliasCount: number;
  dkimReady: boolean;
  mailgunState: string | null;
  dnsRecords: DnsRecord[];
}

interface FreeStats {
  totalUsers: number;
  personalUsers: number;
  suspendedUsers: number;
  deletingUsers: number;
  signupsOpen: boolean;
  mailgunEnabled: boolean;
}

interface Data {
  domains: FreeDomainItem[];
  freeStats: FreeStats;
  blocks: Block[];
  reserved: string[];
  signupsPerDay: Record<string, number>;
  signupsToday: number;
  signupsLast7Days: number;
}

interface FreeUserItem {
  id: string;
  email: string;
  name: string;
  status: string;
  createdAt: string;
  tier: "free" | "personal";
  personalSource: "creem" | "granted" | null;
  personalPeriodEnd: string | null;
  storageUsedBytes: number;
  quotaBytes: number;
  has2fa: boolean;
  hasRecoveryEmail: boolean;
  deletionScheduledFor: string | null;
  sendingPaused: boolean;
  activeSessions: number;
  lastSignIn: string | null;
  aliases: Array<{ address: string; type: string }>;
}

type SubTab = "domains" | "users" | "blocks";

type UserAction =
  | "suspend"
  | "unsuspend"
  | "revoke_sessions"
  | "clear_rate_limits"
  | "reset_2fa"
  | "grant_personal"
  | "revoke_personal"
  | "set_quota"
  | "schedule_delete"
  | "cancel_delete"
  | "purge_now";

const USER_ACTION_LABELS: Record<UserAction, string> = {
  suspend: "Suspend",
  unsuspend: "Switch back on",
  revoke_sessions: "End all sessions",
  clear_rate_limits: "Clear sign-in limits",
  reset_2fa: "Reset 2FA",
  grant_personal: "Grant Personal",
  revoke_personal: "End Personal",
  set_quota: "Set storage quota",
  schedule_delete: "Schedule deletion",
  cancel_delete: "Cancel deletion",
  purge_now: "Delete permanently",
};

const KIND_LABELS: Record<Block["kind"], string> = {
  email: "Email address",
  domain: "Email domain",
  ip: "IP address or range",
};

/** Superadmin > Free mail: free domains, free user management, blocks and reserved names. */
export function FreeControlsPanel({
  canWrite,
  canWriteUsers = false,
  canWriteBilling = false,
}: {
  canWrite: boolean;
  canWriteUsers?: boolean;
  canWriteBilling?: boolean;
}) {
  const [subTab, setSubTab] = useState<SubTab>("domains");
  const [data, setData] = useState<Data | null>(null);
  const [newDomain, setNewDomain] = useState("");
  const [expandedDns, setExpandedDns] = useState<Record<string, boolean>>({});
  const [kind, setKind] = useState<Block["kind"]>("domain");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [name, setName] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // Free users state
  const [users, setUsers] = useState<FreeUserItem[] | null>(null);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userDomains, setUserDomains] = useState<string[]>([]);
  const [userQ, setUserQ] = useState("");
  const [domainFilter, setDomainFilter] = useState("all");
  const [tierFilter, setTierFilter] = useState<"all" | "free" | "personal">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended" | "deleting">("all");
  const [offset, setOffset] = useState(0);
  const pageSize = 25;

  const [selectedUser, setSelectedUser] = useState<FreeUserItem | null>(null);
  const [pendingAction, setPendingAction] = useState<UserAction | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionVerification, setActionVerification] = useState("");
  const [grantDays, setGrantDays] = useState("30");
  const [quotaGb, setQuotaGb] = useState("1");
  const [userActionError, setUserActionError] = useState("");
  const [userActionNotice, setUserActionNotice] = useState("");
  const [userBusy, setUserBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/superadmin/free-controls").catch(() => null);
    if (r?.ok) setData(await r.json());
  }, []);

  const loadUsers = useCallback(async () => {
    const params = new URLSearchParams();
    if (userQ.trim()) params.set("q", userQ.trim());
    if (domainFilter !== "all") params.set("domain", domainFilter);
    if (tierFilter !== "all") params.set("tier", tierFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);
    params.set("limit", String(pageSize));
    params.set("offset", String(offset));
    const r = await fetch(`/api/superadmin/free-users?${params.toString()}`).catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      setUsers(d.users || []);
      setUsersTotal(Number(d.total || 0));
      setUserDomains(d.domains || []);
      if (selectedUser) {
        const updated = (d.users || []).find((u: FreeUserItem) => u.id === selectedUser.id) || null;
        setSelectedUser(updated);
      }
    }
  }, [userQ, domainFilter, tierFilter, statusFilter, offset, selectedUser]);

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/free-controls")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (subTab !== "users") return;
    const t = setTimeout(() => {
      void loadUsers();
    }, 150);
    return () => clearTimeout(t);
  }, [subTab, userQ, domainFilter, tierFilter, statusFilter, offset]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(body: Record<string, unknown>, okMessage?: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { ok, data: d } = await postJson("/api/superadmin/free-controls", body);
      if (!ok) {
        setError(String(d.error || "Something went wrong."));
        return false;
      }
      if (okMessage) setNotice(okMessage);
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function runUserAction() {
    if (!pendingAction || !selectedUser) return;
    setUserBusy(true);
    setUserActionError("");
    setUserActionNotice("");
    try {
      const payload: Record<string, unknown> = {
        action: pendingAction,
        userId: selectedUser.id,
        reason: actionReason,
      };
      if (pendingAction === "reset_2fa") payload.verification = actionVerification;
      if (pendingAction === "grant_personal") payload.days = Number(grantDays) || 30;
      if (pendingAction === "set_quota") payload.quotaGb = Number(quotaGb) || 1;

      const { ok, data: d } = await postJson("/api/superadmin/free-users", payload);
      if (!ok) {
        setUserActionError(String(d.error || "Something went wrong."));
        return;
      }
      const label = USER_ACTION_LABELS[pendingAction];
      setPendingAction(null);
      setActionReason("");
      setActionVerification("");
      if (pendingAction === "purge_now") {
        setSelectedUser(null);
        setUserActionNotice(`${label}: account permanently removed.`);
      } else {
        setUserActionNotice(`${label}: done.`);
      }
      await Promise.all([load(), loadUsers()]);
    } finally {
      setUserBusy(false);
    }
  }

  if (!data) return <div className={`${cardCls} h-40 animate-pulse`} />;

  const shownNames = data.reserved.filter((n) => !filter || n.includes(filter.trim().toLowerCase()));
  const canModerateUsers = canWrite || canWriteUsers;
  const canManagePersonal = canWriteUsers || canWriteBilling;

  return (
    <div className="space-y-4">
      <div className={`${cardCls} px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13.5px] tabular-nums text-[var(--env-muted)]`}>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <span>
            <span className="font-semibold text-[var(--env-text)]">{data.domains.length}</span> free{" "}
            {data.domains.length === 1 ? "domain" : "domains"}
          </span>
          <span>
            <span className="font-semibold text-[var(--env-text)]">{data.freeStats.totalUsers}</span> free{" "}
            {data.freeStats.totalUsers === 1 ? "user" : "users"}
          </span>
          <span>
            <span className="font-semibold text-[var(--env-text)]">{data.freeStats.personalUsers}</span> Personal
          </span>
          {data.freeStats.suspendedUsers > 0 && (
            <span>
              <span className="font-semibold text-[var(--env-text)]">{data.freeStats.suspendedUsers}</span> suspended
            </span>
          )}
          <span>
            <span className="font-semibold text-[var(--env-text)]">{data.signupsToday}</span> today ·{" "}
            <span className="font-semibold text-[var(--env-text)]">{data.signupsLast7Days}</span> last 7 days
          </span>
        </div>
        <span className="text-[12.5px]">
          Sign-ups:{" "}
          <StateText state={data.freeStats.signupsOpen ? "ok" : "warn"}>
            {data.freeStats.signupsOpen ? "Open" : "Paused"}
          </StateText>
        </span>
      </div>

      <div
        style={{ borderColor: "var(--env-card-border)" }}
        className="inline-flex rounded-full border p-0.5 bg-[var(--env-row-hover)] text-xs"
      >
        {(
          [
            { key: "domains", label: `Domains (${data.domains.length})` },
            { key: "users", label: `Free users (${data.freeStats.totalUsers})` },
            { key: "blocks", label: `Blocks & reserved (${data.blocks.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setSubTab(t.key);
              setError("");
              setNotice("");
            }}
            style={subTab === t.key ? { backgroundColor: "var(--env-card-bg)" } : undefined}
            className={`px-3 py-1.5 rounded-full cursor-pointer transition ${
              subTab === t.key ? "font-medium text-[var(--env-text)]" : "text-[var(--env-muted)] hover:text-current"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "domains" && (
        <Section
          title="Free email domains"
          subtitle="Domains available for free sign-up and Zinq Personal aliases. Pausing sign-ups keeps existing mailboxes working."
        >
          {canWrite && (
            <form
              className="flex flex-wrap items-end gap-2 mb-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await send({ op: "add_domain", domain: newDomain }, `Added ${newDomain.trim().toLowerCase()}.`)) {
                  setNewDomain("");
                }
              }}
            >
              <label className="block flex-1 min-w-[220px] max-w-sm">
                <span className="block text-[12.5px] font-medium mb-1">Add a free domain</span>
                <input
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  className={`${inputCls} w-full`}
                  placeholder="zinq.me"
                />
              </label>
              <button type="submit" className={btnPrimary} disabled={busy || !newDomain.trim()}>
                Add domain
              </button>
            </form>
          )}
          <ErrorText>{error}</ErrorText>
          {notice && <p className="text-[13px] text-[#15803D] dark:text-[#4ADE80] mb-3">{notice}</p>}

          <div className="divide-y divide-[var(--env-card-border)] text-[13px]">
            {data.domains.map((d) => {
              const dnsOpen = Boolean(expandedDns[d.domain]);
              return (
                <div key={d.domain} className="py-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold">{d.domain}</span>
                        <StateText state={d.enabled ? "ok" : "warn"}>{d.enabled ? "Open" : "Paused"}</StateText>
                        {d.isDefault && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium border border-[var(--env-card-border)]">
                            Default
                          </span>
                        )}
                        <span className="text-[12px] text-[var(--env-muted)]">
                          {d.builtIn ? "Built-in" : "Added"}
                        </span>
                      </div>
                      <div className="text-[12.5px] text-[var(--env-muted)] mt-0.5 tabular-nums">
                        {d.userCount} {d.userCount === 1 ? "mailbox" : "mailboxes"} · {d.aliasCount}{" "}
                        {d.aliasCount === 1 ? "alias" : "aliases"} · DKIM {d.dkimReady ? "ready" : "missing"}
                        {data.freeStats.mailgunEnabled && (
                          <> · Mailgun: {d.mailgunState || "not added"}</>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className={btnSecondary}
                        onClick={() => setExpandedDns((prev) => ({ ...prev, [d.domain]: !prev[d.domain] }))}
                      >
                        <span className="inline-flex items-center gap-1">
                          {dnsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          DNS records
                        </span>
                      </button>
                      {canWrite && data.freeStats.mailgunEnabled && (
                        <button
                          type="button"
                          className={btnSecondary}
                          disabled={busy}
                          onClick={() => send({ op: "verify_mailgun", domain: d.domain }, `Checked Mailgun for ${d.domain}.`)}
                        >
                          Verify Mailgun
                        </button>
                      )}
                      {canWrite && d.enabled && !d.isDefault && (
                        <button
                          type="button"
                          className={btnSecondary}
                          disabled={busy}
                          onClick={() => send({ op: "default_domain", domain: d.domain }, `${d.domain} is now the default.`)}
                        >
                          Set default
                        </button>
                      )}
                      {canWrite && (
                        <button
                          type="button"
                          className={btnSecondary}
                          disabled={busy}
                          onClick={() =>
                            send(
                              { op: "toggle_domain", domain: d.domain, enabled: !d.enabled },
                              `${d.domain} ${d.enabled ? "paused" : "opened"} for new sign-ups.`
                            )
                          }
                        >
                          {d.enabled ? "Pause sign-ups" : "Open sign-ups"}
                        </button>
                      )}
                      {canWrite && !d.builtIn && d.userCount === 0 && (
                        <button
                          type="button"
                          className={btnDanger}
                          disabled={busy}
                          onClick={() => send({ op: "remove_domain", domain: d.domain }, `Removed ${d.domain}.`)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  {dnsOpen && (
                    <div className="rounded-xl border border-[var(--env-card-border)] p-3 bg-[var(--env-row-hover)]/40 overflow-x-auto">
                      {d.dnsRecords.length === 0 ? (
                        <Empty>No DNS records generated yet.</Empty>
                      ) : (
                        <table className="w-full text-left text-[12px]">
                          <thead className="text-[var(--env-muted)] border-b border-[var(--env-card-border)]">
                            <tr>
                              <th className="py-1.5 pr-3 font-medium">Type</th>
                              <th className="py-1.5 pr-3 font-medium">Host</th>
                              <th className="py-1.5 pr-3 font-medium">Value</th>
                              <th className="py-1.5 font-medium">Purpose</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--env-card-border)]">
                            {d.dnsRecords.map((rec, idx) => (
                              <tr key={`${rec.type}-${rec.host}-${idx}`}>
                                <td className="py-1.5 pr-3 font-medium whitespace-nowrap">
                                  {rec.type}
                                  {rec.priority !== null ? ` (${rec.priority})` : ""}
                                </td>
                                <td className="py-1.5 pr-3 font-mono whitespace-nowrap">{rec.host}</td>
                                <td className="py-1.5 pr-3 font-mono break-all max-w-md">{rec.value || "(set ZINQ_SERVER_IP)"}</td>
                                <td className="py-1.5 text-[var(--env-muted)]">{rec.purpose}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {subTab === "users" && (
        <div className="space-y-4">
          {!selectedUser ? (
            <Section
              title="Free and Personal users"
              subtitle="Browse, filter and manage accounts on your free domains."
            >
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--env-muted)]" />
                  <input
                    value={userQ}
                    onChange={(e) => {
                      setUserQ(e.target.value);
                      setOffset(0);
                    }}
                    placeholder="Filter by email, name or user ID"
                    className={`${inputCls} w-full pl-8`}
                    aria-label="Filter free users"
                  />
                </div>
                <ZinqSelect
                  aria-label="Filter by domain"
                  size="field"
                  className="min-w-[130px]"
                  value={domainFilter}
                  onChange={(v) => {
                    setDomainFilter(v);
                    setOffset(0);
                  }}
                  options={[
                    { value: "all", label: "All domains" },
                    ...userDomains.map((dom) => ({ value: dom, label: `@${dom}` })),
                  ]}
                />
                <ZinqSelect
                  aria-label="Filter by tier"
                  size="field"
                  className="min-w-[130px]"
                  value={tierFilter}
                  onChange={(v) => {
                    setTierFilter(v as "all" | "free" | "personal");
                    setOffset(0);
                  }}
                  options={[
                    { value: "all", label: "All tiers" },
                    { value: "free", label: "Free" },
                    { value: "personal", label: "Personal" },
                  ]}
                />
                <ZinqSelect
                  aria-label="Filter by status"
                  size="field"
                  className="min-w-[130px]"
                  value={statusFilter}
                  onChange={(v) => {
                    setStatusFilter(v as "all" | "active" | "suspended" | "deleting");
                    setOffset(0);
                  }}
                  options={[
                    { value: "all", label: "All statuses" },
                    { value: "active", label: "Active" },
                    { value: "suspended", label: "Suspended" },
                    { value: "deleting", label: "Deleting" },
                  ]}
                />
              </div>

              {userActionNotice && (
                <p className="text-[13px] text-[#15803D] dark:text-[#4ADE80] mb-3">{userActionNotice}</p>
              )}

              {users === null ? (
                <div className="h-32 animate-pulse rounded-xl bg-[var(--env-row-hover)]" />
              ) : users.length === 0 ? (
                <Empty>No free users match these filters.</Empty>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead className="border-b border-[var(--env-card-border)] text-[12px] text-[var(--env-muted)]">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Account</th>
                          <th className="py-2 pr-3 font-medium">Tier</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 font-medium">Storage</th>
                          <th className="py-2 pr-3 font-medium">Last sign-in</th>
                          <th className="py-2 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--env-card-border)]">
                        {users.map((u) => (
                          <tr key={u.id} className="hover:bg-[var(--env-row-hover)]/50">
                            <td className="py-2.5 pr-3">
                              <div className="font-medium">{u.email}</div>
                              <div className="text-[12px] text-[var(--env-muted)]">
                                {u.name} · joined {fmtDate(u.createdAt)}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              {u.tier === "personal" ? (
                                <StateText state="ok">
                                  Personal {u.personalSource === "creem" ? "(paid)" : "(granted)"}
                                </StateText>
                              ) : (
                                "Free"
                              )}
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              {u.deletionScheduledFor ? (
                                <StateText state="warn">Deleting {fmtDate(u.deletionScheduledFor)}</StateText>
                              ) : u.status === "suspended" ? (
                                <StateText state="down">Suspended</StateText>
                              ) : u.sendingPaused ? (
                                <StateText state="warn">Sending paused</StateText>
                              ) : (
                                <StateText state="ok">Active</StateText>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                              {fmtBytes(u.storageUsedBytes)} / {fmtBytes(u.quotaBytes)}
                            </td>
                            <td className="py-2.5 pr-3 text-[var(--env-muted)] whitespace-nowrap">
                              {fmtDate(u.lastSignIn, true)}
                            </td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                className={btnSecondary}
                                onClick={() => {
                                  setSelectedUser(u);
                                  setPendingAction(null);
                                  setUserActionError("");
                                  setUserActionNotice("");
                                  setQuotaGb(String(Math.max(1, Math.round((u.quotaBytes / 1024 ** 3) * 10) / 10)));
                                }}
                              >
                                Manage
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {usersTotal > pageSize && (
                    <div className="mt-4 pt-3 border-t border-[var(--env-card-border)] flex items-center justify-between text-[12.5px] text-[var(--env-muted)]">
                      <span>
                        Showing {offset + 1} to {Math.min(offset + pageSize, usersTotal)} of {usersTotal}
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className={btnSecondary}
                          disabled={offset === 0}
                          onClick={() => setOffset(Math.max(0, offset - pageSize))}
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          className={btnSecondary}
                          disabled={offset + pageSize >= usersTotal}
                          onClick={() => setOffset(offset + pageSize)}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </Section>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                className={btnSecondary}
                onClick={() => {
                  setSelectedUser(null);
                  setPendingAction(null);
                }}
              >
                Back to free users
              </button>
              <Section
                title={selectedUser.email}
                subtitle={`${selectedUser.name} · Joined ${fmtDate(selectedUser.createdAt)}`}
              >
                <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-3 text-[13px]">
                  <div>
                    <dt className="text-[var(--env-muted)]">Status</dt>
                    <dd className="mt-0.5">
                      {selectedUser.deletionScheduledFor ? (
                        <StateText state="warn">Deleting on {fmtDate(selectedUser.deletionScheduledFor)}</StateText>
                      ) : selectedUser.status === "suspended" ? (
                        <StateText state="down">Suspended</StateText>
                      ) : (
                        <StateText state="ok">Active</StateText>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--env-muted)]">Plan</dt>
                    <dd className="mt-0.5 font-medium">
                      {selectedUser.tier === "personal"
                        ? `Zinq Personal (${selectedUser.personalSource === "creem" ? "Creem" : "granted"})`
                        : "Zinq Free"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--env-muted)]">Storage</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">
                      {fmtBytes(selectedUser.storageUsedBytes)} of {fmtBytes(selectedUser.quotaBytes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--env-muted)]">Last sign-in</dt>
                    <dd className="mt-0.5 font-medium">{fmtDate(selectedUser.lastSignIn, true)}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--env-muted)]">Two-factor</dt>
                    <dd className="mt-0.5 font-medium">{selectedUser.has2fa ? "On" : "Off"}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--env-muted)]">Recovery email</dt>
                    <dd className="mt-0.5 font-medium">{selectedUser.hasRecoveryEmail ? "Added" : "None"}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--env-muted)]">Active sessions</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">{selectedUser.activeSessions}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--env-muted)]">Sending</dt>
                    <dd className="mt-0.5">
                      {selectedUser.sendingPaused ? (
                        <StateText state="warn">Paused</StateText>
                      ) : (
                        <StateText state="ok">Normal</StateText>
                      )}
                    </dd>
                  </div>
                </dl>

                {selectedUser.aliases.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-[var(--env-card-border)] text-[12.5px]">
                    <span className="text-[var(--env-muted)] mr-2">Addresses & held names:</span>
                    <span className="inline-flex flex-wrap gap-1.5">
                      {selectedUser.aliases.map((a) => (
                        <span
                          key={a.address}
                          className="px-2 py-0.5 rounded-lg border border-[var(--env-card-border)]"
                        >
                          {a.address} ({a.type === "reserved" ? "held" : a.type})
                        </span>
                      ))}
                    </span>
                  </div>
                )}

                {(canModerateUsers || canManagePersonal) && (
                  <div className="mt-5 pt-4 border-t border-[var(--env-card-border)] space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {canModerateUsers && (
                        <>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              setPendingAction(selectedUser.status === "suspended" ? "unsuspend" : "suspend");
                              setUserActionError("");
                              setUserActionNotice("");
                            }}
                          >
                            {selectedUser.status === "suspended" ? "Switch back on" : "Suspend"}
                          </button>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              setPendingAction("revoke_sessions");
                              setUserActionError("");
                              setUserActionNotice("");
                            }}
                          >
                            End all sessions
                          </button>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              setPendingAction("clear_rate_limits");
                              setUserActionError("");
                              setUserActionNotice("");
                            }}
                          >
                            Clear sign-in limits
                          </button>
                        </>
                      )}
                      {canWriteUsers && (
                        <>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              setPendingAction("reset_2fa");
                              setUserActionError("");
                              setUserActionNotice("");
                            }}
                          >
                            Reset 2FA
                          </button>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              setPendingAction("set_quota");
                              setUserActionError("");
                              setUserActionNotice("");
                            }}
                          >
                            Set storage quota
                          </button>
                        </>
                      )}
                      {canManagePersonal && selectedUser.personalSource !== "creem" && (
                        <button
                          type="button"
                          className={btnSecondary}
                          onClick={() => {
                            setPendingAction(selectedUser.tier === "personal" ? "revoke_personal" : "grant_personal");
                            setUserActionError("");
                            setUserActionNotice("");
                          }}
                        >
                          {selectedUser.tier === "personal" ? "End Personal" : "Grant Personal"}
                        </button>
                      )}
                      {canModerateUsers && (
                        <>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              setPendingAction(selectedUser.deletionScheduledFor ? "cancel_delete" : "schedule_delete");
                              setUserActionError("");
                              setUserActionNotice("");
                            }}
                          >
                            {selectedUser.deletionScheduledFor ? "Cancel deletion" : "Schedule deletion"}
                          </button>
                          <button
                            type="button"
                            className={btnDanger}
                            onClick={() => {
                              setPendingAction("purge_now");
                              setUserActionError("");
                              setUserActionNotice("");
                            }}
                          >
                            Delete permanently
                          </button>
                        </>
                      )}
                    </div>

                    {userActionNotice && (
                      <p className="text-[13px] text-[#15803D] dark:text-[#4ADE80]">{userActionNotice}</p>
                    )}

                    {pendingAction && (
                      <div className="rounded-xl border border-[var(--env-card-border)] p-4 space-y-3 max-w-xl">
                        <div className="text-[13.5px] font-semibold">{USER_ACTION_LABELS[pendingAction]}</div>
                        <p className="text-[12.5px] text-[var(--env-muted)]">
                          {pendingAction === "purge_now"
                            ? "Permanently deletes this mailbox, all messages, attachments and sessions, and retires the address so nobody else can register it."
                            : pendingAction === "grant_personal"
                              ? "Grants Zinq Personal (10 GB, 25 MB attachments, no footer, held address active) for the chosen number of days."
                              : pendingAction === "revoke_personal"
                                ? "Returns the account to Zinq Free (1 GB, footer on sent mail) and holds its extra free-domain addresses."
                                : pendingAction === "schedule_delete"
                                  ? "Suspends the account, ends all sessions, and schedules permanent deletion in 14 days."
                                  : "Saved in the platform audit log and visible in the person's security log."}
                        </p>

                        {pendingAction === "grant_personal" && (
                          <label className="block max-w-[180px]">
                            <span className="block text-[12.5px] font-medium mb-1">Duration (days)</span>
                            <input
                              type="number"
                              min={1}
                              max={3650}
                              value={grantDays}
                              onChange={(e) => setGrantDays(e.target.value)}
                              className={`${inputCls} w-full`}
                            />
                          </label>
                        )}

                        {pendingAction === "set_quota" && (
                          <label className="block max-w-[180px]">
                            <span className="block text-[12.5px] font-medium mb-1">Storage quota (GB)</span>
                            <input
                              type="number"
                              min={0.1}
                              max={100}
                              step={0.5}
                              value={quotaGb}
                              onChange={(e) => setQuotaGb(e.target.value)}
                              className={`${inputCls} w-full`}
                            />
                          </label>
                        )}

                        {pendingAction === "reset_2fa" && (
                          <label className="block">
                            <span className="block text-[12.5px] font-medium mb-1">How did you check who they are?</span>
                            <textarea
                              value={actionVerification}
                              onChange={(e) => setActionVerification(e.target.value)}
                              rows={2}
                              className={`${inputCls} w-full h-auto py-2`}
                              placeholder="For example: confirmed the code sent to their recovery email"
                            />
                          </label>
                        )}

                        <label className="block">
                          <span className="block text-[12.5px] font-medium mb-1">Reason (saved in the audit log)</span>
                          <textarea
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            rows={2}
                            className={`${inputCls} w-full h-auto py-2`}
                          />
                        </label>
                        <ErrorText>{userActionError}</ErrorText>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={
                              userBusy ||
                              actionReason.trim().length < 5 ||
                              (pendingAction === "reset_2fa" && actionVerification.trim().length < 5)
                            }
                            className={
                              pendingAction === "suspend" ||
                              pendingAction === "reset_2fa" ||
                              pendingAction === "purge_now"
                                ? btnDanger
                                : btnPrimary
                            }
                            onClick={runUserAction}
                          >
                            {userBusy ? "Working..." : USER_ACTION_LABELS[pendingAction]}
                          </button>
                          <button type="button" className={btnSecondary} onClick={() => setPendingAction(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Section>
            </div>
          )}
        </div>
      )}

      {subTab === "blocks" && (
        <div className="space-y-4">
          <Section
            title="Sign-up blocks"
            subtitle="Blocked addresses can't be used for free sign-up, recovery email or business sign-up. Throwaway email services are always refused."
          >
            {canWrite && (
              <form
                className="flex flex-wrap items-end gap-2 mb-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await send({ op: "block", kind, value, reason })) {
                    setValue("");
                    setReason("");
                  }
                }}
              >
                <div>
                  <span className="block text-[12.5px] font-medium mb-1">Type</span>
                  <ZinqSelect
                    aria-label="Type"
                    size="field"
                    className="min-w-[150px]"
                    value={kind}
                    onChange={(v) => setKind(v as Block["kind"])}
                    options={(Object.keys(KIND_LABELS) as Block["kind"][]).map((k) => ({ value: k, label: KIND_LABELS[k] }))}
                  />
                </div>
                <label className="block">
                  <span className="block text-[12.5px] font-medium mb-1">Value</span>
                  <input
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className={`${inputCls} w-56`}
                    placeholder={kind === "ip" ? "203.0.113.0/24" : kind === "domain" ? "spam-domain.com" : "name@example.com"}
                  />
                </label>
                <label className="block flex-1 min-w-[180px]">
                  <span className="block text-[12.5px] font-medium mb-1">Reason</span>
                  <input value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} w-full`} />
                </label>
                <button type="submit" className={btnSecondary} disabled={busy || !value.trim() || reason.trim().length < 3}>
                  Add block
                </button>
              </form>
            )}
            <ErrorText>{error}</ErrorText>
            {data.blocks.length === 0 ? (
              <Empty>Nothing blocked.</Empty>
            ) : (
              <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
                {data.blocks.map((b) => (
                  <li key={b.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{b.value}</div>
                      <div className="text-[12.5px] text-[var(--env-muted)] truncate">
                        {KIND_LABELS[b.kind]} · {b.reason} · {b.created_by}, {fmtDate(b.created_at)}
                      </div>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        className={btnSecondary}
                        disabled={busy}
                        onClick={() => send({ op: "unblock", id: b.id })}
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Reserved names"
            subtitle={`${data.reserved.length} names nobody can claim on the free domains, such as admin or support.`}
          >
            <div className="flex flex-wrap items-end gap-2 mb-3">
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className={`${inputCls} w-48`}
                placeholder="Filter"
                aria-label="Filter names"
              />
              {canWrite && (
                <form
                  className="flex gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await send({ op: "reserve", name })) setName("");
                  }}
                >
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={`${inputCls} w-48`}
                    placeholder="New name"
                    aria-label="Name to reserve"
                  />
                  <button type="submit" className={btnSecondary} disabled={busy || !name.trim()}>
                    Reserve
                  </button>
                </form>
              )}
            </div>
            {shownNames.length === 0 ? (
              <Empty>No names match.</Empty>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {shownNames.map((n) => (
                  <span
                    key={n}
                    className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1.5 rounded-lg border border-[var(--env-card-border)] text-[12.5px]"
                  >
                    {n}
                    {canWrite && (
                      <button
                        type="button"
                        title={`Release ${n}`}
                        aria-label={`Release ${n}`}
                        disabled={busy}
                        onClick={() => send({ op: "unreserve", name: n })}
                        className="h-5 w-5 inline-flex items-center justify-center rounded hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}
