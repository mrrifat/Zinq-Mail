"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ZinqSelect } from "@/components/ZinqSelect";

const COMPETITORS = [
  {
    id: "gws_starter",
    label: "Google Workspace Business Starter",
    yearlyPerSeat: 7.0,
    monthlyPerSeat: 8.4,
  },
  {
    id: "gws_standard",
    label: "Google Workspace Business Standard",
    yearlyPerSeat: 14.0,
    monthlyPerSeat: 16.8,
  },
  {
    id: "m365_basic",
    label: "Microsoft 365 Business Basic",
    yearlyPerSeat: 7.0,
    monthlyPerSeat: 8.4,
  },
  {
    id: "m365_standard",
    label: "Microsoft 365 Business Standard",
    yearlyPerSeat: 14.0,
    monthlyPerSeat: 16.8,
  },
  {
    id: "proton_essentials",
    label: "Proton Mail Essentials",
    yearlyPerSeat: 6.99,
    monthlyPerSeat: 7.99,
  },
  {
    id: "fastmail_standard",
    label: "Fastmail Standard",
    yearlyPerSeat: 5.0,
    monthlyPerSeat: 6.0,
  },
] as const;

const BANDS = [
  { name: "Solo", maxSeats: 3, yearly: 4, monthly: 5, storage: "15 GB pooled" },
  { name: "Team", maxSeats: 15, yearly: 19, monthly: 24, storage: "150 GB pooled" },
  { name: "Business", maxSeats: 50, yearly: 49, monthly: 59, storage: "750 GB pooled" },
  { name: "Scale", maxSeats: 200, yearly: 149, monthly: 179, storage: "4 TB pooled" },
  { name: "Enterprise", maxSeats: Infinity, yearly: 499, monthly: 499, storage: "10 TB pooled" },
];

export function SavingsCalculator() {
  const [seats, setSeats] = useState(25);
  const [billing, setBilling] = useState<"yearly" | "monthly">("yearly");
  const [competitorId, setCompetitorId] = useState<string>("gws_starter");

  const result = useMemo(() => {
    const comp = COMPETITORS.find((c) => c.id === competitorId) || COMPETITORS[0];
    const band = BANDS.find((b) => seats <= b.maxSeats) || BANDS[BANDS.length - 1];
    const zinqMonthly = billing === "yearly" ? band.yearly : band.monthly;
    const compPerSeat =
      billing === "yearly" ? comp.yearlyPerSeat : comp.monthlyPerSeat;
    const compMonthly = seats * compPerSeat;
    const monthlySavings = Math.max(0, compMonthly - zinqMonthly);
    const annualSavings = monthlySavings * 12;
    const perSeatEffective = zinqMonthly / Math.max(1, seats);
    return {
      comp,
      band,
      zinqMonthly,
      compMonthly,
      annualSavings,
      perSeatEffective,
    };
  }, [seats, billing, competitorId]);

  return (
    <div className="rounded-3xl mk-card bg-white p-6 sm:p-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] pb-6">
        <div>
          <h3 className="font-display text-xl font-semibold text-[#111827]">
            What you&apos;d save
          </h3>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Compare Zinq Mail pricing against per-seat email providers
          </p>
        </div>

        <div className="inline-flex rounded-full border border-[#E5E7EB] bg-[#F8F9FB] p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setBilling("yearly")}
            className={`rounded-full px-3 py-1.5 transition cursor-pointer ${
              billing === "yearly"
                ? "bg-white text-[#111827] mk-chip"
                : "text-[#6B7280] hover:text-[#111827]"
            }`}
          >
            Annual
          </button>
          <button
            type="button"
            onClick={() => setBilling("monthly")}
            className={`rounded-full px-3 py-1.5 transition cursor-pointer ${
              billing === "monthly"
                ? "bg-white text-[#111827] mk-chip"
                : "text-[#6B7280] hover:text-[#111827]"
            }`}
          >
            Monthly
          </button>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-center">
        <div className="min-w-0 space-y-6">
          <div>
            <div className="flex items-center justify-between text-sm font-medium text-[#111827]">
              <label htmlFor="seat-slider">Team size (mailboxes)</label>
              <span className="text-sm font-semibold tabular-nums text-[#111827]">
                {seats} {seats === 1 ? "mailbox" : "mailboxes"}
              </span>
            </div>
            <input
              id="seat-slider"
              type="range"
              min={1}
              max={200}
              value={seats}
              onChange={(e) => setSeats(Number(e.target.value))}
              className="mt-4 w-full accent-[#C94A1E]"
            />
            <div className="mt-1.5 flex justify-between text-[12px] tabular-nums text-[#6B7280]">
              <span>1</span>
              <span>15 (Team)</span>
              <span>50 (Business)</span>
              <span>200 (Scale)</span>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#111827]">
              Your current email provider
            </label>
            <ZinqSelect
              aria-label="Your current email provider"
              size="md"
              className="mt-2"
              value={competitorId}
              onChange={setCompetitorId}
              options={COMPETITORS.map((c) => {
                const rate = billing === "yearly" ? c.yearlyPerSeat : c.monthlyPerSeat;
                return {
                  value: c.id,
                  label: `${c.label} ($${rate.toFixed(2)}/seat/mo)`,
                };
              })}
            />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[#E5E7EB] bg-[#F8F9FB] p-6 sm:p-7">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs text-[#6B7280]">{result.comp.label}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[#6B7280] line-through">
                ${result.compMonthly.toFixed(0)}/mo
              </div>
              <div className="text-xs tabular-nums text-[#6B7280]">
                ${(result.compMonthly * 12).toFixed(0)}/year
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-[#111827]">
                Zinq {result.band.name} ({result.band.storage})
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[#111827]">
                ${result.zinqMonthly}/mo
              </div>
              <div className="text-xs tabular-nums text-[#6B7280]">
                ~${result.perSeatEffective.toFixed(2)}/mailbox effective
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E7EB] pt-5">
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">
                You save each year
              </div>
              <div className="mt-0.5 text-3xl font-semibold tabular-nums text-[#111827]">
                ${result.annualSavings.toFixed(0)}/yr
              </div>
            </div>

            <Link
              href="/signup"
              prefetch={false}
              className="inline-flex h-9 items-center rounded-full mk-btn-primary px-4 text-sm font-medium text-white transition"
            >
              Start free trial
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
