"use client";

import { useEffect, useState } from "react";
import { composeUrl } from "@/lib/mail/mailto";
import { Empty, Section, StateText, btnSecondary, cardCls, fmtDate } from "./ui";

interface OnboardingRow {
  orgId: string;
  name: string;
  plan: string;
  billingStatus: string;
  createdAt: string;
  ageDays: number;
  ownerEmail: string;
  domains: number;
  verifiedDomains: number;
  pendingDomains: string[];
  mailboxes: number;
  sent14d: number;
  step: string;
  stalled: boolean;
}

const STEP_HELP: Record<string, string> = {
  add_domain: "Signed up but never added a domain.",
  verify_domain: "Added a domain but the DNS records aren't in place yet.",
  add_mailboxes: "Domain works, but nobody else has a mailbox yet.",
  send_mail: "Mailboxes exist, but no email sent in 14 days.",
};

function useJson<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => active && setData(d))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [url, tick]);
  return { data, failed, reload: () => setTick((t) => t + 1) };
}

/** Superadmin > Onboarding: customers stuck in setup and the step they're on. */
export function OnboardingPanel() {
  const { data, failed } = useJson<{ steps: Record<string, string>; rows: OnboardingRow[] }>("/api/superadmin/insights?part=onboarding");
  if (failed) return <Empty>Couldn&apos;t load the onboarding list.</Empty>;
  if (!data) return <div className={`${cardCls} h-40 animate-pulse`} />;
  const stalled = data.rows.filter((r) => r.stalled).length;
  return (
    <Section
      title="Customers still setting up"
      subtitle="Organisations that haven't finished setup, stuck ones first. Stuck means more than 3 days old. A short, helpful email at the right step usually gets them over the line."
    >
      {data.rows.length === 0 ? (
        <Empty>Everyone has finished setup.</Empty>
      ) : (
        <>
          <p className="mb-3 text-[12.5px] text-[var(--env-muted)]">
            {data.rows.length} in setup, {stalled} stuck.
          </p>
          <ul className="divide-y divide-[var(--env-card-border)]">
            {data.rows.map((r) => (
              <li key={r.orgId} className="py-2.5 flex flex-wrap items-start justify-between gap-3 text-[13px]">
                <div className="min-w-0">
                  <div className="flex flex-wrap gap-x-2">
                    <span className="font-medium">{r.name}</span>
                    <span className="text-[var(--env-muted)]">
                      {r.plan || "No plan"} · {r.billingStatus || "unknown"} · signed up {fmtDate(r.createdAt)} ({r.ageDays} {r.ageDays === 1 ? "day" : "days"})
                    </span>
                  </div>
                  <div className="mt-0.5 text-[12.5px]">
                    <StateText state={r.stalled ? "warn" : "off"}>Next: {data.steps[r.step] || r.step}</StateText>
                    <span className="text-[var(--env-muted)]"> · {STEP_HELP[r.step]}</span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--env-muted)] break-words">
                    {r.verifiedDomains}/{r.domains} domains verified
                    {r.pendingDomains.length > 0 && ` (waiting: ${r.pendingDomains.join(", ")})`} · {r.mailboxes} mailboxes · {r.sent14d} sent in 14 days
                    {r.ownerEmail && ` · owner ${r.ownerEmail}`}
                  </div>
                </div>
                {r.ownerEmail && (
                  <a className={`${btnSecondary} inline-flex items-center`} href={composeUrl(r.ownerEmail, "Need a hand setting up Zinq Mail?")} target="_blank" rel="noopener noreferrer">
                    Email owner
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

interface Security {
  hours: number;
  totalFailures: number;
  byAccount: Array<{ email: string; orgName: string; failures: number; addresses: number; lastAt: string; succeededSince: boolean }>;
  byAddress: Array<{ ip: string; failures: number; accounts: number; lastAt: string }>;
  adminsWithout2fa: Array<{ email: string; role: string; orgName: string }>;
  adminResets7d: number;
}

/** Superadmin > Security: sign-in attacks and weak admin accounts. */
export function SecurityPanel() {
  const [hours, setHours] = useState(24);
  const { data, failed } = useJson<Security>(`/api/superadmin/insights?part=security&hours=${hours}`);
  if (failed) return <Empty>Couldn&apos;t load the security overview.</Empty>;
  if (!data) return <div className={`${cardCls} h-40 animate-pulse`} />;
  return (
    <div className="space-y-4">
      <Section
        title="Failed sign-ins"
        subtitle="Wrong passwords and wrong two-step codes. One network address failing on many accounts is someone guessing passwords. Many failures on one account with no success after means someone is targeting that person."
        action={
          <div className="flex gap-1.5">
            {[24, 24 * 7].map((h) => (
              <button
                key={h}
                type="button"
                className={btnSecondary}
                aria-pressed={hours === h}
                style={hours === h ? { background: "var(--env-row-hover)" } : undefined}
                onClick={() => setHours(h)}
              >
                {h === 24 ? "24 hours" : "7 days"}
              </button>
            ))}
          </div>
        }
      >
        {data.totalFailures === 0 ? (
          <Empty>No failed sign-ins in this period.</Empty>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="text-[13px] font-semibold mb-2">By account ({data.totalFailures} failures)</h3>
              <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
                {data.byAccount.map((a) => (
                  <li key={a.email} className="py-2">
                    <div className="font-medium break-all">{a.email}</div>
                    <div className="text-[12.5px] text-[var(--env-muted)]">
                      {a.orgName && `${a.orgName} · `}
                      {a.failures} failed from {a.addresses} {a.addresses === 1 ? "address" : "addresses"} · last {fmtDate(a.lastAt, true)} ·{" "}
                      {a.succeededSince ? <StateText state="ok">signed in since</StateText> : <StateText state="warn">no success since</StateText>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-[13px] font-semibold mb-2">By network address</h3>
              <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
                {data.byAddress.map((a) => (
                  <li key={a.ip} className="py-2">
                    <div className="font-medium tabular-nums">{a.ip}</div>
                    <div className="text-[12.5px] text-[var(--env-muted)]">
                      {a.failures} failed on {a.accounts} {a.accounts === 1 ? "account" : "accounts"} · last {fmtDate(a.lastAt, true)}
                      {a.accounts >= 3 && (
                        <>
                          {" · "}
                          <StateText state="down">Likely password guessing</StateText>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Section>

      <Section
        title="Owners and admins without two-step sign-in"
        subtitle="These accounts can manage a whole organisation with just a password. Business customers only; a passkey counts as two-step."
      >
        {data.adminsWithout2fa.length === 0 ? (
          <Empty>Every owner and admin uses two-step sign-in.</Empty>
        ) : (
          <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
            {data.adminsWithout2fa.map((a) => (
              <li key={a.email} className="py-2 flex flex-wrap gap-x-2">
                <span className="font-medium break-all">{a.email}</span>
                <span className="text-[var(--env-muted)]">
                  {a.role === "owner" ? "Owner" : "Admin"}
                  {a.orgName && ` · ${a.orgName}`}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12.5px] text-[var(--env-muted)]">
          Organisation admins reset two-step sign-in or signed people out {data.adminResets7d} {data.adminResets7d === 1 ? "time" : "times"} in the last 7 days.
        </p>
      </Section>
    </div>
  );
}
