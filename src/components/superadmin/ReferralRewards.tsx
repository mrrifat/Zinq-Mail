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
 * Free months a referrer earned that are waiting: their team's next Creem
 * renewal is refunded automatically (monthly: one month per renewal; yearly:
 * once 12 are earned), and free users get theirs when they start a team.
 * Read-only: nothing here needs staff action.
 */
export function ReferralRewards() {
  const [rows, setRows] = useState<Pending[] | null>(null);

  const load = useCallback(() => {
    fetch("/api/superadmin/referral-rewards")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => setRows(d.pending || []))
      .catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  return (
    <Section
      title="Referral months waiting"
      subtitle="Added automatically: the next monthly renewal is refunded, a yearly renewal once 12 are earned, and free users get theirs when they start a team. Nothing to do here."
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
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
