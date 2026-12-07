import { Gift } from "lucide-react";
import {
  AFFILIATE_COMMISSION_MONTHS,
  AFFILIATE_COMMISSION_PERCENT,
  AFFILIATE_JOIN_URL,
} from "@/lib/cloud/affiliate-config";

const INFO_URL = "https://zinqmail.com/affiliates";

/**
 * "Refer a team" invitation shown to every signed-in user (free, trial and
 * paid) in Plan & Billing and webmail Settings. Joining happens on Creem.
 */
export function ReferCard({ compact = false }: { compact?: boolean }) {
  const join = AFFILIATE_JOIN_URL || INFO_URL;
  return (
    <section className="rounded-2xl border border-[#F6C2A8] bg-[#FDF1EB] p-5 dark:border-[#7A3A1E] dark:bg-[#2A1A12]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex gap-3">
          <Gift className="mt-0.5 h-5 w-5 shrink-0 text-[#B4481C] dark:text-[#F09F7A]" />
          <div>
            <h2 className="text-sm font-semibold text-[#11151B] dark:text-[#EEF1EA]">
              Refer a team, earn {AFFILIATE_COMMISSION_PERCENT}%
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5A6370] dark:text-[#B4BDC8]">
              Know a business that needs email? Get {AFFILIATE_COMMISSION_PERCENT}% of everything they pay in their first{" "}
              {AFFILIATE_COMMISSION_MONTHS} months. Anyone can join, free users too.
              {!compact && " Payouts by bank transfer or USDC through Creem."}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <a
            href={join}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-[#E8693A] px-3 py-1.5 text-xs font-semibold text-[#11151B] hover:brightness-95"
          >
            Get my referral link
          </a>
          <a
            href={INFO_URL}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-[#E3E6DE] bg-white px-3 py-1.5 text-xs font-semibold text-[#11151B] hover:bg-[#F7F8F4] dark:border-zinc-700 dark:bg-zinc-900 dark:text-[#EEF1EA]"
          >
            How it works
          </a>
        </div>
      </div>
    </section>
  );
}
