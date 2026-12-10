"use client";

import { useCallback, useEffect, useState } from "react";
import { Empty, Section, fmtDate } from "./ui";

interface Pending {
  referred_org_id: string;
  referrer_email: string | null;
  referrer_org_id: string | null;
  referrer_subscription_id: string | null;
  months: number;
  created_at: string;
}

/**
 * Free months a referrer earned that we couldn't add on our own: their team
 * pays through a Creem subscription (refund one month in Creem, then mark it
 * done) or they are still on a free address (it is added when they start a team).
 */
export function ReferralRewards() {
  const [rows, setRows] = useState<Pending[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/superadmin/referral-rewards")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => setRows(d.pending || []))
      .catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  const done = async (id: string) => {
    setBusy(id);
    await fetch("/api/superadmin/referral-rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ referredOrgId: id }),
    }).catch(() => null);
    setBusy(null);
    load();
  };

  return (
    <Section
      title="Referral months to add"
      subtitle="For a Creem subscription, refund one month's payment in Creem, then mark it done. Free users get theirs when they start a team."
    >
      {!rows || rows.length === 0 ? (
        <Empty>None waiting.</Empty>
      ) : (
        <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
          {rows.map((r) => (
            <li key={r.referred_org_id} className="py-2 flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                <span className="font-medium">{r.referrer_email || "Unknown user"}</span>
                <span className="text-[var(--env-muted)]">
                  {" "}
                  · {r.months} month · {r.referrer_subscription_id ? "Creem subscription" : "no subscription"} ·{" "}
                  {fmtDate(r.created_at)}
                </span>
              </span>
              {r.referrer_subscription_id && (
                <button
                  type="button"
                  disabled={busy === r.referred_org_id}
                  onClick={() => done(r.referred_org_id)}
                  className="shrink-0 rounded-lg border border-[var(--env-card-border)] px-2.5 py-1 text-[12.5px] font-medium hover:bg-[var(--env-hover,transparent)] disabled:opacity-50"
                >
                  Mark done
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
