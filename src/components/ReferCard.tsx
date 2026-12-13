"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Gift } from "lucide-react";
import { AFFILIATE_COMMISSION_MONTHS, AFFILIATE_COMMISSION_PERCENT } from "@/lib/cloud/affiliate-config";

interface Referral {
  link: string;
  signups: number;
  paying: number;
  monthsApplied: number;
  monthsPending: number;
  maxMonths: number;
  partnerUrl: string;
  rewardIsPersonal?: boolean;
}

const INFO_URL = "https://zinqmail.com/affiliates";

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * "Refer a team" card for every signed-in person (free, trial and paid), in
 * Plan & Billing and webmail Settings. The link is made here on zinqmail.com;
 * nobody has to leave the app or sign up anywhere else to get one.
 */
export function ReferCard({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<Referral | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/cloud/referrals")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Referral) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return null;

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is still visible to select */
    }
  };

  const earned = data ? data.monthsApplied + data.monthsPending : 0;

  return (
    <section className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex gap-3">
        <Gift className="mt-0.5 h-5 w-5 shrink-0 text-[var(--env-muted)]" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-[var(--env-text)]">
            {data?.rewardIsPersonal ? "Refer a team, get a free month of Personal" : "Refer a team, get a free month"}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--env-muted)]">
            {data?.rewardIsPersonal
              ? `Share your link. When a team you referred pays for Zinq, you get a month of Zinq Personal free (10 GB, no footer, mail apps), up to ${data.maxMonths} months. It ends on its own, nothing to pay.`
              : `Share your link. When a team you referred pays for Zinq, you get one month free, up to ${data?.maxMonths ?? 12} months.`}
            {!compact && !data?.rewardIsPersonal && " It is added on its own: a longer trial or prepaid year, or your next monthly payment refunded."}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-xl border border-[var(--env-card-border)] bg-[var(--sl-muted)] px-3 py-1.5 font-mono text-xs text-[var(--env-text)] dark:border-zinc-700 dark:bg-zinc-950">
              {data ? data.link : "Making your link…"}
            </code>
            <button
              type="button"
              onClick={copy}
              disabled={!data}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>

          {data && (
            <p className="mt-2 text-xs text-[var(--env-muted)]">
              {plural(data.signups, "team")} signed up, {data.paying} paying.{" "}
              {earned > 0 &&
                `You've earned ${plural(earned, "free month")}${
                  data.monthsPending > 0 ? `, ${data.monthsPending} added at your next payment` : ""
                }.`}
            </p>
          )}

          <p className="mt-3 text-xs text-[var(--env-muted)]">
            Run a blog, agency or newsletter? Earn {AFFILIATE_COMMISSION_PERCENT}% cash for{" "}
            {AFFILIATE_COMMISSION_MONTHS} months instead.{" "}
            <a href={INFO_URL} target="_blank" rel="noreferrer" className="font-medium text-[var(--env-text)] underline">
              Partner program
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
