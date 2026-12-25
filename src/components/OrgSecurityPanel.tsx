"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { eventLabel, formatEventTime, isWarningEvent } from "./settings/SecurityExtras";
import { sendRequest } from "@/lib/client-request";
import { ZinqSelect } from "@/components/ZinqSelect";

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
  const tr = useTranslations("admin");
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
        setError(json.error || tr("couldNotSave"));
        return;
      }
      onNotify("Security settings saved");
      await load();
    } finally {
      setSaving(false);
    }
  }

  if (unavailable) return null;
  if (!data) return <div className={`${card} p-5 text-[13px] text-[var(--env-muted)]`}>{tr("loadingSecuritySettings")}</div>;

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
              <a href="/settings?tab=security" className="font-semibold underline underline-offset-2">{tr("setUp2faAndPasskeys")}</a>
            </>
          )}
        </div>
      )}

      {(data.signInRisks || []).length > 0 && (
        <div className={`${card} p-5`}>
          <h3 className="text-[15px] font-semibold">{tr("failedSignInsLast7")}</h3>
          <p className="mt-1 text-[13px] text-[var(--env-muted)]">{tr("wrongPasswordsOrCodesOn")}</p>
          <ul className="mt-3 divide-y divide-[var(--env-card-border)] text-[13px]">
            {(data.signInRisks || []).map((r) => {
              const risky = !r.succeededSince && (r.failures >= 5 || r.addresses >= 3);
              return (
                <li key={r.email} className="py-2 flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium break-all">{r.email}</span>
                  <span className="text-[12.5px] text-[var(--env-muted)]">{tr("failuresFailedFromAddresses", { failures: r.failures, addresses: r.addresses })}{" "}{r.addresses === 1 ? tr("place") : tr("places")}{" "}{tr("lastFormateventtime", { formatEventTime: formatEventTime(r.lastAt) })}{" "}
                    {r.succeededSince ? (
                      <span>{tr("signedInFineSince")}</span>
                    ) : (
                      <span className={risky ? "font-medium text-[var(--env-warning)]" : ""}>
                        {risky ? tr("worthALook") : tr("noSignInSince")}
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
            <h3 className="text-[15px] font-semibold">{tr("requireTwoFactorAuthentication")}</h3>
            <p className="mt-1 text-[13px] text-[var(--env-muted)]">{tr("everyoneMustUseAnAuthenticator")}</p>
            {data.policy.require2fa ? null : data.usersWithout2fa.length > 0 ? (
              <p className="mt-2 text-[12.5px] text-[var(--env-muted)]">
                {data.usersWithout2fa.length} {data.usersWithout2fa.length === 1 ? tr("personHasnT") : tr("peopleHavenT")}{" "}{tr("setUp2faYet")}{" "}{data.usersWithout2fa.slice(0, 5).join(", ")}
                {data.usersWithout2fa.length > 5 ? "..." : ""}
              </p>
            ) : (
              <p className="mt-2 text-[12.5px] text-emerald-700 dark:text-emerald-400">{tr("everyoneAlreadyUses2fa")}</p>
            )}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={data.policy.require2fa}
            aria-label={tr("requireTwoFactorAuthentication")}
            disabled={saving}
            onClick={() => save({ require2fa: !data.policy.require2fa })}
            className={`relative h-6 w-11 shrink-0 rounded-full transition cursor-pointer disabled:opacity-50 ${
              data.policy.require2fa ? "bg-[var(--env-accent)]" : "bg-black/15 dark:bg-white/20"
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
        <h3 className="text-[15px] font-semibold">{tr("passwordRules")}</h3>
        <p className="mt-1 max-w-2xl text-[13px] text-[var(--env-muted)]">{tr("appliedWheneverAPasswordIs")}</p>
        <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <label htmlFor="org-password-min" className="block text-xs font-medium text-[var(--env-muted)] mb-1.5">{tr("minimumLength")}</label>
            <ZinqSelect
              id="org-password-min"
              size="field"
              className="w-52"
              value={pwMin}
              onChange={setPwMin}
              options={[
                { value: "0", label: tr("noOrganisationRule") },
                ...[8, 10, 12, 14, 16, 20].map((n) => ({ value: String(n), label: tr("nCharacters", { n }) })),
              ]}
            />
          </div>
          <label className="flex h-10 cursor-pointer items-center gap-2.5 text-[13px]">
            <input
              type="checkbox"
              checked={pwMixed}
              onChange={(e) => setPwMixed(e.target.checked)}
              className="h-4 w-4 accent-[var(--env-accent)]"
            />{tr("mustIncludeLettersAndNumbers")}</label>
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center rounded-full px-4 text-[13px] font-medium sl-btn-primary cursor-pointer disabled:opacity-50"
            disabled={saving}
            onClick={() => save({ passwordPolicy: { minLength: Number(pwMin) || 0, requireMixed: pwMixed } })}
          >{tr("savePasswordRules")}</button>
        </div>
      </div>

      <div className={`${card} p-5`}>
        <h3 className="text-[15px] font-semibold">{tr("allowedNetworksIpAllowlist")}</h3>
        <p className="mt-1 max-w-2xl text-[13px] text-[var(--env-muted)]">{tr("onlyAllowSignInTo")}{" "}
          <code className="font-mono">{data.yourIp || "unknown"}</code>.
        </p>
        <textarea
          value={allowText}
          onChange={(e) => setAllowText(e.target.value)}
          rows={4}
          placeholder={data.yourIp || "203.0.113.0/24"}
          aria-label={tr("allowedIpAddresses")}
          className="mt-3 w-full max-w-md rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-3 font-mono text-[13px] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/60"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={saving} onClick={() => save({ ipAllowlist: allowText })}>{tr("saveAllowlist")}</button>
          {data.yourIp && !allowText.includes(data.yourIp) && (
            <button
              type="button"
              className="h-10 px-3 text-[13px] font-semibold text-[var(--env-accent-ink)] hover:underline cursor-pointer"
              onClick={() => setAllowText((t) => (t.trim() ? `${t.trim()}\n${data.yourIp}` : data.yourIp))}
            >{tr("addMyCurrentIp")}</button>
          )}
        </div>
      </div>

      <div className={`${card} p-5`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold">{tr("securityLog")}</h3>
            <p className="mt-1 text-[13px] text-[var(--env-muted)]">{tr("signInsFailedAttemptsAnd")}</p>
          </div>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={tr("filterByPersonIpOr")}
            aria-label={tr("filterSecurityLog")}
            className="h-9 w-64 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-[13px]"
          />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-[12px] tracking-[0.06em] text-[var(--env-muted)]">
                <th className="py-2 pr-4 font-semibold">{tr("when")}</th>
                <th className="py-2 pr-4 font-semibold">{tr("person")}</th>
                <th className="py-2 pr-4 font-semibold">{tr("event")}</th>
                <th className="py-2 pr-4 font-semibold">IP</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-[var(--env-muted)]">{tr("nothingRecordedYet")}</td>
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
