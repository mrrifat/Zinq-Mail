"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { eventLabel } from "@/components/settings/SecurityExtras";
import { Empty, ErrorText, Section, StateText, btnDanger, btnPrimary, btnSecondary, cardCls, fmtBytes, fmtDate, inputCls, postJson } from "./ui";

interface Hit {
  id: string;
  email: string;
  name: string;
  org_name: string;
  role: string;
  status: string;
  kind: "user" | "invite";
}

interface Detail {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  created_at: string;
  org: { id: string; name: string; plan_id: string; status: string };
  plan: string;
  lastSignIn: string | null;
  activeSessions: number;
  has2fa: boolean;
  passkeys: number;
  hasRecoveryEmail: boolean;
  storageUsedBytes: number;
  quotaBytes: number;
  deletionScheduledFor: string | null;
  events: Array<{ type: string; ip: string; detail: string; created_at: string }>;
  pendingInvites: Array<{ id: string; email: string; personal_email: string; expires_at: string }>;
}

type Action = "reset_2fa" | "suspend" | "unsuspend" | "clear_rate_limits" | "resend_invite";

const ACTION_LABELS: Record<Action, string> = {
  reset_2fa: "Reset 2FA",
  suspend: "Suspend",
  unsuspend: "Switch back on",
  clear_rate_limits: "Clear sign-in limits",
  resend_invite: "Resend invite",
};

const PLAN_NAMES: Record<string, string> = {
  free: "Free",
  personal: "Personal",
  solo: "Solo",
  team: "Team",
  business: "Business",
  scale: "Scale",
  enterprise: "Enterprise",
};

/** Superadmin > Users: find a person, see what support needs, act with a reason. */
export function UsersPanel({ canWrite, isPlatformOwner }: { canWrite: boolean; isPlatformOwner: boolean }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [pending, setPending] = useState<{ action: Action; inviteId?: string } | null>(null);
  const [reason, setReason] = useState("");
  const [verification, setVerification] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const t = setTimeout(() => {
      fetch(`/api/superadmin/users?q=${encodeURIComponent(term)}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d) => setHits(d.results || []))
        .catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function open(id: string) {
    setPending(null);
    setNotice("");
    setError("");
    const r = await fetch(`/api/superadmin/users?id=${encodeURIComponent(id)}`).catch(() => null);
    if (r?.ok) setDetail((await r.json()).user);
  }

  async function run() {
    if (!pending || !detail) return;
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await postJson("/api/superadmin/users/actions", {
        action: pending.action,
        userId: detail.id,
        inviteId: pending.inviteId,
        reason,
        verification: pending.action === "reset_2fa" ? verification : undefined,
      });
      if (!ok) {
        setError(String(data.error || "Something went wrong."));
        return;
      }
      setNotice(`${ACTION_LABELS[pending.action]}: done.`);
      setPending(null);
      setReason("");
      setVerification("");
      await open(detail.id);
    } finally {
      setBusy(false);
    }
  }

  const lockedOwner = detail?.role === "owner" && !isPlatformOwner;
  const actions: Action[] = detail
    ? (["reset_2fa", detail.status === "suspended" ? "unsuspend" : "suspend", "clear_rate_limits"] as Action[])
    : [];

  return (
    <div className="space-y-4">
      <div className="relative w-full sm:w-96">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--env-muted)]" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (e.target.value.trim().length < 2) setHits(null);
          }}
          placeholder="Search by email address, name or user ID"
          className={`${inputCls} w-full pl-8`}
          aria-label="Search users"
        />
      </div>

      {hits && !detail && (
        <div className={`${cardCls} divide-y divide-[var(--env-card-border)]`}>
          {hits.length === 0 ? (
            <div className="p-4">
              <Empty>No one matches that.</Empty>
            </div>
          ) : (
            hits.map((h) => (
              <button
                key={`${h.kind}-${h.id}`}
                type="button"
                disabled={h.kind === "invite"}
                onClick={() => open(h.id)}
                className="w-full text-left px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer disabled:cursor-default"
              >
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium truncate">{h.email}</div>
                  <div className="text-[12.5px] text-[var(--env-muted)] truncate">
                    {h.name} · {h.org_name || "No organisation"} · {h.role}
                  </div>
                </div>
                <span className="text-[12.5px] text-[var(--env-muted)]">
                  {h.kind === "invite" ? "Invited, not joined" : h.status === "suspended" ? "Suspended" : "Active"}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {detail && (
        <div className="space-y-4">
          <button type="button" className={btnSecondary} onClick={() => setDetail(null)}>
            Back to results
          </button>
          <Section title={detail.email} subtitle={`${detail.name} · ${detail.org.name || "No organisation"} · ${detail.role}`}>
            <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-3 text-[13px]">
              <div>
                <dt className="text-[var(--env-muted)]">Status</dt>
                <dd className="mt-0.5">
                  {detail.deletionScheduledFor ? (
                    <StateText state="warn">Deleting on {fmtDate(detail.deletionScheduledFor)}</StateText>
                  ) : detail.status === "suspended" ? (
                    <StateText state="down">Suspended</StateText>
                  ) : (
                    <StateText state="ok">Active</StateText>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--env-muted)]">Plan</dt>
                <dd className="mt-0.5 font-medium">{PLAN_NAMES[detail.plan] || detail.plan || "None"}</dd>
              </div>
              <div>
                <dt className="text-[var(--env-muted)]">Joined</dt>
                <dd className="mt-0.5 font-medium">{fmtDate(detail.created_at)}</dd>
              </div>
              <div>
                <dt className="text-[var(--env-muted)]">Last sign-in</dt>
                <dd className="mt-0.5 font-medium">{fmtDate(detail.lastSignIn, true)}</dd>
              </div>
              <div>
                <dt className="text-[var(--env-muted)]">Two-factor</dt>
                <dd className="mt-0.5 font-medium">
                  {detail.has2fa ? "On" : "Off"}
                  {detail.passkeys > 0 ? `, ${detail.passkeys} passkey${detail.passkeys === 1 ? "" : "s"}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--env-muted)]">Recovery email</dt>
                <dd className="mt-0.5 font-medium">{detail.hasRecoveryEmail ? "Added" : "None"}</dd>
              </div>
              <div>
                <dt className="text-[var(--env-muted)]">Storage</dt>
                <dd className="mt-0.5 font-medium tabular-nums">
                  {fmtBytes(detail.storageUsedBytes)} of {fmtBytes(detail.quotaBytes)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--env-muted)]">Signed-in devices</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{detail.activeSessions}</dd>
              </div>
            </dl>

            {canWrite && (
              <div className="mt-5 pt-4 border-t border-[var(--env-card-border)] space-y-3">
                {lockedOwner ? (
                  <Empty>This person owns their organisation. Only platform owners can change their account.</Empty>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {actions.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={btnSecondary}
                        onClick={() => {
                          setPending({ action: a });
                          setError("");
                          setNotice("");
                        }}
                      >
                        {ACTION_LABELS[a]}
                      </button>
                    ))}
                  </div>
                )}
                {notice && <p className="text-[13px] text-[#15803D] dark:text-[#4ADE80]">{notice}</p>}
                {pending && (
                  <div className="rounded-lg border border-[var(--env-card-border)] p-4 space-y-3 max-w-xl">
                    <div className="text-[13.5px] font-semibold">{ACTION_LABELS[pending.action]}</div>
                    <p className="text-[12.5px] text-[var(--env-muted)]">
                      {pending.action === "reset_2fa"
                        ? "Removes their authenticator app, backup codes and passkeys, and signs them out everywhere. They sign in with their password only."
                        : pending.action === "suspend"
                          ? "Signs them out everywhere and blocks sign-in. Their mail keeps arriving."
                          : pending.action === "unsuspend"
                            ? "Lets them sign in again."
                            : pending.action === "resend_invite"
                              ? "Sends a fresh invite link that works for 7 days."
                              : "Removes the temporary blocks after too many attempts, so they can try again now."}{" "}
                      The person sees this change in their security log.
                    </p>
                    {pending.action === "reset_2fa" && (
                      <label className="block">
                        <span className="block text-[12.5px] font-medium mb-1">How did you check who they are?</span>
                        <textarea
                          value={verification}
                          onChange={(e) => setVerification(e.target.value)}
                          rows={2}
                          className={`${inputCls} w-full h-auto py-2`}
                          placeholder="For example: confirmed the code sent to their recovery email"
                        />
                      </label>
                    )}
                    <label className="block">
                      <span className="block text-[12.5px] font-medium mb-1">Reason (saved in the audit log)</span>
                      <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={`${inputCls} w-full h-auto py-2`} />
                    </label>
                    <ErrorText>{error}</ErrorText>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy || reason.trim().length < 5 || (pending.action === "reset_2fa" && verification.trim().length < 5)}
                        className={pending.action === "suspend" || pending.action === "reset_2fa" ? btnDanger : btnPrimary}
                        onClick={run}
                      >
                        {busy ? "Working..." : ACTION_LABELS[pending.action]}
                      </button>
                      <button type="button" className={btnSecondary} onClick={() => setPending(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Section>

          {detail.pendingInvites.length > 0 && (
            <Section title="Pending invites in this organisation">
              <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
                {detail.pendingInvites.map((i) => (
                  <li key={i.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{i.email}</div>
                      <div className="text-[12.5px] text-[var(--env-muted)] truncate">
                        Sent to {i.personal_email} · link ends {fmtDate(i.expires_at)}
                      </div>
                    </div>
                    {canWrite && (
                      <button type="button" className={btnSecondary} onClick={() => setPending({ action: "resend_invite", inviteId: i.id })}>
                        Resend invite
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Recent security events" subtitle="The last 20 entries from their security log.">
            {detail.events.length === 0 ? (
              <Empty>Nothing logged yet.</Empty>
            ) : (
              <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
                {detail.events.map((e, i) => (
                  <li key={i} className="py-2 flex flex-wrap justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium">{eventLabel(e.type)}</div>
                      {e.detail && <div className="text-[12.5px] text-[var(--env-muted)] truncate">{e.detail}</div>}
                    </div>
                    <div className="text-[12.5px] text-[var(--env-muted)] tabular-nums">
                      {fmtDate(e.created_at, true)}
                      {e.ip ? ` · ${e.ip}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}
