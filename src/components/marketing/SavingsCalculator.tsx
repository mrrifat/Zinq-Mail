"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Calculator, ArrowRight } from "lucide-react";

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
    const savingsPct = compMonthly > 0 ? Math.round((monthlySavings / compMonthly) * 100) : 0;
    const perSeatEffective = zinqMonthly / Math.max(1, seats);
    return {
      comp,
      band,
      zinqMonthly,
      compMonthly,
      annualSavings,
      savingsPct,
      perSeatEffective,
    };
  }, [seats, billing, competitorId]);

  return (
    <div className="rounded-3xl border border-[#E3E6DE] bg-white p-6 shadow-sm sm:p-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E3E6DE] pb-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11151B] text-[#E8693A]">
            <Calculator className="h-5 w-5" />
          </span>
          <div>
            <h3 className="font-display text-xl font-bold text-[#11151B]">
              Calculate Your Annual Email Savings
            </h3>
            <p className="text-xs text-[#5A6370]">
              Compare Zinq Cloud flat-band pricing on zinqmail.com against per-seat suites
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-full border border-[#E3E6DE] bg-[#F7F8F4] p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setBilling("yearly")}
            className={`rounded-full px-3.5 py-1.5 transition cursor-pointer ${
              billing === "yearly"
                ? "bg-[#11151B] text-white shadow-sm"
                : "text-[#5A6370] hover:text-[#11151B]"
            }`}
          >
            Annual (Save up to 20%)
          </button>
          <button
            type="button"
            onClick={() => setBilling("monthly")}
            className={`rounded-full px-3.5 py-1.5 transition cursor-pointer ${
              billing === "monthly"
                ? "bg-[#11151B] text-white shadow-sm"
                : "text-[#5A6370] hover:text-[#11151B]"
            }`}
          >
            Monthly
          </button>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2 lg:items-center">
        <div className="space-y-6">
          <div>
            <div className="flex items-center justify-between text-sm font-medium text-[#11151B]">
              <label htmlFor="seat-slider">Team size (mailboxes)</label>
              <span className="rounded-full bg-[#11151B] px-3 py-1 font-mono text-xs font-semibold text-[#E8693A]">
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
              className="mt-4 w-full accent-[#11151B]"
            />
            <div className="mt-1.5 flex justify-between font-mono text-[11px] text-[#5A6370]">
              <span>1</span>
              <span>15 (Team)</span>
              <span>50 (Business)</span>
              <span>200 (Scale)</span>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#11151B]">
              Your current email provider
            </label>
            <select
              value={competitorId}
              onChange={(e) => setCompetitorId(e.target.value)}
              className="mt-2 w-full rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] px-3.5 py-2.5 text-sm text-[#11151B] focus:border-[#11151B] focus:outline-none"
            >
              {COMPETITORS.map((c) => {
                const rate = billing === "yearly" ? c.yearlyPerSeat : c.monthlyPerSeat;
                return (
                  <option key={c.id} value={c.id}>
                    {c.label} (${rate.toFixed(2)}/seat/mo)
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-[#0D1014] p-6 text-white sm:p-7">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs text-[#9AA3AE]">{result.comp.label}</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#9AA3AE] line-through decoration-rose-400/80">
                ${result.compMonthly.toFixed(0)}/mo
              </div>
              <div className="text-xs text-[#5A6370]">
                ${(result.compMonthly * 12).toFixed(0)}/year
              </div>
            </div>
            <div>
              <div className="text-xs text-[#E8693A]">
                Zinq {result.band.name} ({result.band.storage})
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-white">
                ${result.zinqMonthly}/mo
              </div>
              <div className="text-xs text-[#9AA3AE]">
                ~${result.perSeatEffective.toFixed(2)}/mailbox effective
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#E8693A]">
                You save every year
              </div>
              <div className="mt-0.5 font-display text-3xl font-bold text-white">
                ${result.annualSavings.toFixed(0)}/yr
                <span className="ml-2 text-sm font-medium text-[#E8693A]">
                  ({result.savingsPct}% less)
                </span>
              </div>
            </div>

            <Link
              href="/signup"
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#E8693A] px-5 py-2.5 text-sm font-semibold text-[#11151B] hover:brightness-95 transition"
            >
              Switch &amp; Save <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
