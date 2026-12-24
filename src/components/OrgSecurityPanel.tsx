"use client";

import { useCallback, useEffect, useState } from "react";
import { eventLabel, formatEventTime, isWarningEvent } from "./settings/SecurityExtras";
import { sendRequest } from "@/lib/client-request";

interface OrgSecurityData {
  policy: { require2fa: boolean; ipAllowlist: string[] };
  passwordPolicy?: { minLength: number; requireMixed: boolean };
  yourIp: string;
  usersWithout2fa: string[];
  signInRisks?: Array<{ email: string; failures: number; addresses: number; lastAt: string; succeededSince: boolean }>;
  events: Array<{
    id: string;
    type: string;
    actor_email: string;
    ip: string;
    detail: string;
    created_at: string;
  }>;
}

const card = "rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] ";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full sl-btn-primary text-[13px] font-medium cursor-pointer disabled:opacity-50";

/** Owner/admin controls: require 2FA, IP allowlist, and the organisation's security log. */
export function OrgSecurityPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [data, setData] = useState<OrgSecurityData | null>(null);
  const [unavailable, setUnavailable] = useState("");
  const [allowText, setAllowText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [pwMin, setPwMin] = useState("0");
  const [pwMixed, setPwMixed] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/security");
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setUnavailable(json.error || "Not available");
      return;
    }
    setData(json);
    setAllowText((json.policy?.ipAllowlist || []).join("\n"));
    setPwMin(String(json.passwordPolicy?.minLength || 0));
    setPwMixed(Boolean(json.passwordPolicy?.requireMixed));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function save(patch: {
    require2fa?: boolean;
    ipAllowlist?: string;
    passwordPolicy?: { minLength: number; requireMixed: boolean };
  }) {
    setSaving(true);
    setError("");
    try {
      const res = await sendRequest("/api/admin/security", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Could not save");
        return;
      }
      onNotify("Security settings saved");
      await load();
    } finally {
      setSaving(false);
    }
  }

  if (unavailable) return null;
  if (!data) return <div className={`${card} p-5 text-[13px] text-[var(--env-muted)]`}>Loading security settings...</div>;

  const events = data.events.filter(
    (e) => !filter || `${e.actor_email} ${e.ip} ${eventLabel(e.type)} ${e.detail}`.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-500/10 px-3 py-2 text-[13px] text-red-700 dark:text-red-300">
          {error}
          {/two-factor/i.test(error) && (
            <>
              {" "}
              <a href="/settings?tab=security" className="font-semibold underline underline-offset-2">
                Set up 2FA and passkeys now
              </a>
            </>
          )}
        </div>
      )}

      {(data.signInRisks || []).length > 0 && (
        <div className={`${card} p-5`}>
          <h3 className="text-[15px] font-semibold">Failed sign-ins, last 7 days</h3>
          <p className="mt-1 text-[13px] text-[var(--env-muted)]">
            Wrong passwords or codes on these mailboxes. A few are normal typos. Many failures with no sign-in after, or from many
            places, can mean someone is guessing the password: sign them out and reset the password in Mailboxes.
          </p>
          <ul className="mt-3 divide-y divide-[var(--env-card-border)] text-[13px]">
            {(data.signInRisks || []).map((r) => {
              const risky = !r.succeededSince && (r.failures >= 5 || r.addresses >= 3);
              return (
                <li key={r.email} className="py-2 flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium break-all">{r.email}</span>
                  <span className="text-[12.5px] text-[var(--env-muted)]">
                    {r.failures} failed from {r.addresses} {r.addresses === 1 ? "place" : "places"} · last {formatEventTime(r.lastAt)} ·{" "}
                    {r.succeededSince ? (
                      <span>signed in fine since</span>
                    ) : (
                      <span className={risky ? "font-medium text-[#A15C07] dark:text-[#FBBF24]" : ""}>
                        {risky ? "worth a look" : "no sign-in since"}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className={`${card} p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h3 className="text-[15px] font-semibold">Require two-factor authentication</h3>
            <p className="mt-1 text-[13px] text-[var(--env-muted)]">
              Everyone must use an authenticator app to sign in. People without 2FA are signed out and set it up at
              their next sign-in. Mail apps must use App Passwords.
            </p>
            {data.policy.require2fa ? null : data.usersWithout2fa.length > 0 ? (
              <p className="mt-2 text-[12.5px] text-[var(--env-muted)]">
                {data.usersWithout2fa.length} {data.usersWithout2fa.length === 1 ? "person hasn't" : "people haven't"} set
                up 2FA yet: {data.usersWithout2fa.slice(0, 5).join(", ")}
                {data.usersWithout2fa.length > 5 ? "..." : ""}
              </p>
            ) : (
              <p className="mt-2 text-[12.5px] text-emerald-700 dark:text-emerald-400">Everyone already uses 2FA.</p>
            )}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={data.policy.require2fa}
            aria-label="Require two-factor authentication"
            disabled={saving}
            onClick={() => save({ require2fa: !data.policy.require2fa })}
            className={`relative h-6 w-11 shrink-0 rounded-full transition cursor-pointer disabled:opacity-50 ${
              data.policy.require2fa ? "bg-[var(--env-accent)]" : "bg-[#C9CDC2] dark:bg-[#3A434F]"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                data.policy.require2fa ? "left-[22px]" : "left-0.5"
              }`}
            />
          </button>
        </div>
      </div>

      <div className={`${card} p-5`}>
        <h3 className="text-[15px] font-semibold">Password rules</h3>
        <p className="mt-1 max-w-2xl text-[13px] text-[var(--env-muted)]">
          Applied whenever a password is set for a mailbox in your organisation, including ones you create or reset.
          Passwords people already have keep working until they next change them.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <label htmlFor="org-password-min" className="block text-xs font-medium text-[var(--env-muted)] mb-1.5">
              Minimum length
            </label>
            <select
              id="org-password-min"
              value={pwMin}
              onChange={(e) => setPwMin(e.target.value)}
              className="h-10 w-48 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-[13px] zinq-input-focus"
            >
              <option value="0">No organisation rule</option>
              {[8, 10, 12, 14, 16, 20].map((n) => (
                <option key={n} value={n}>
                  {n} characters
                </option>
              ))}
            </select>
          </div>
          <label className="flex h-10 cursor-pointer items-center gap-2.5 text-[13px]">
            <input
              type="checkbox"
              checked={pwMixed}
              onChange={(e) => setPwMixed(e.target.checked)}
              className="h-4 w-4 accent-[var(--env-accent)]"
            />
            Must include letters and numbers
          </label>
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center rounded-full px-4 text-[13px] font-medium sl-btn-primary cursor-pointer disabled:opacity-50"
            disabled={saving}
            onClick={() => save({ passwordPolicy: { minLength: Number(pwMin) || 0, requireMixed: pwMixed } })}
          >
            Save password rules
          </button>
        </div>
      </div>

      <div className={`${card} p-5`}>
        <h3 className="text-[15px] font-semibold">Allowed networks (IP allowlist)</h3>
        <p className="mt-1 max-w-2xl text-[13px] text-[var(--env-muted)]">
          Only allow sign-in to webmail, IMAP, SMTP and calendar sync from these IP addresses or ranges, one per line
          (like 203.0.113.7 or 203.0.113.0/24). Leave empty to allow any network. Your current IP is{" "}
          <code className="font-mono">{data.yourIp || "unknown"}</code>.
        </p>
        <textarea
          value={allowText}
          onChange={(e) => setAllowText(e.target.value)}
          rows={4}
          placeholder={data.yourIp || "203.0.113.0/24"}
          aria-label="Allowed IP addresses"
          className="mt-3 w-full max-w-md rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-3 font-mono text-[13px] focus:outline-none focus:ring-2 focus:ring-[#E8693A]/60"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={saving} onClick={() => save({ ipAllowlist: allowText })}>
            Save allowlist
          </button>
          {data.yourIp && !allowText.includes(data.yourIp) && (
            <button
              type="button"
              className="h-10 px-3 text-[13px] font-semibold text-[var(--env-accent-ink)] hover:underline cursor-pointer"
              onClick={() => setAllowText((t) => (t.trim() ? `${t.trim()}\n${data.yourIp}` : data.yourIp))}
            >
              Add my current IP
            </button>
          )}
        </div>
      </div>

      <div className={`${card} p-5`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold">Security log</h3>
            <p className="mt-1 text-[13px] text-[var(--env-muted)]">
              Sign-ins, failed attempts and security changes across your organisation.
            </p>
          </div>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by person, IP or event"
            aria-label="Filter security log"
            className="h-9 w-64 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-[13px]"
          />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-[12px] tracking-[0.06em] text-[var(--env-muted)]">
                <th className="py-2 pr-4 font-semibold">When</th>
                <th className="py-2 pr-4 font-semibold">Person</th>
                <th className="py-2 pr-4 font-semibold">Event</th>
                <th className="py-2 pr-4 font-semibold">IP</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-[var(--env-muted)]">
                    Nothing recorded yet.
                  </td>
                </tr>
              )}
              {events.slice(0, 200).map((e) => (
                <tr key={e.id} className="border-t border-[var(--env-card-border)] align-top">
                  <td className="py-2 pr-4 whitespace-nowrap text-[var(--env-muted)]">{formatEventTime(e.created_at)}</td>
                  <td className="py-2 pr-4">{e.actor_email}</td>
                  <td className={`py-2 pr-4 ${isWarningEvent(e.type) ? "text-amber-700 dark:text-amber-400" : ""}`}>
                    {eventLabel(e.type)}
                    {e.detail ? <span className="text-[var(--env-muted)]"> · {e.detail}</span> : null}
                  </td>
                  <td className="py-2 pr-4 font-mono text-[12px]">{e.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
