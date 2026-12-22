"use client";

import Image from "next/image";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { FREE_DOMAINS, type FreeDomain } from "@/lib/free/constants";
import { localePath } from "@/lib/marketing/i18n";
import type { Locale } from "@/i18n/locales";

/* ------------------------------------------------------------------ */
/* Pricing data (mirrors src/lib/cloud/plans.ts)                       */
/* ------------------------------------------------------------------ */

export const BANDS = [
  { id: "solo", name: "Solo", max: 3, yearly: 4, monthly: 5, storage: "15 GB" },
  { id: "team", name: "Team", max: 15, yearly: 19, monthly: 24, storage: "150 GB" },
  { id: "business", name: "Business", max: 50, yearly: 49, monthly: 59, storage: "750 GB" },
  { id: "scale", name: "Scale", max: 200, yearly: 149, monthly: 179, storage: "4 TB" },
] as const;

// Annual per-seat benchmark ($7/user/month).
export const BENCHMARK_PER_SEAT = 7;

function bandFor(people: number) {
  return BANDS.find((b) => people <= b.max) ?? BANDS[BANDS.length - 1];
}

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/* ------------------------------------------------------------------ */
/* Hero: live seat counter                                             */
/* ------------------------------------------------------------------ */

export function SeatCounter() {
  const t = useTranslations("marketing.interactive");
  const [people, setPeople] = useState(25);
  const band = bandFor(people);
  const theirs = people * BENCHMARK_PER_SEAT;
  const ours = band.yearly;
  const saved = Math.max(0, (theirs - ours) * 12);

  const step = (d: number) => setPeople((p) => Math.min(200, Math.max(1, p + d)));

  return (
    <div className="rounded-[20px] border border-[#11151B] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <label htmlFor="hero-people" className="text-sm font-medium text-[#11151B]">
          {t("peopleOnTeam")}
        </label>
        <div className="flex items-center gap-1 rounded-full border border-[#E3E6DE] bg-[#F7F8F4] p-1">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={t("removeOne")}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#11151B] transition hover:bg-white"
          >
            <Minus className="h-4 w-4" />
          </button>
          <input
            id="hero-people"
            type="number"
            min={1}
            max={200}
            value={people}
            onChange={(e) => setPeople(Math.min(200, Math.max(1, Number(e.target.value) || 1)))}
            className="w-12 bg-transparent text-center font-display text-lg font-bold tabular-nums text-[#11151B] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          />
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={t("addOne")}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#11151B] transition hover:bg-white"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      <input
        type="range"
        min={1}
        max={200}
        value={people}
        onChange={(e) => setPeople(Number(e.target.value))}
        aria-label={t("teamSize")}
        className="zinq-range mt-5 w-full"
      />

      <dl className="mt-5 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-[#F7F8F4] p-4">
          <dt className="text-xs text-[#5A6370]">{t("perSeatLabel")}</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-[#5A6370]">
            <s className="decoration-[#11151B]/35 decoration-2">{usd(theirs)}</s>
            <span className="text-sm font-medium">{t("perMonth")}</span>
          </dd>
        </div>
        <div className="rounded-2xl bg-[#11151B] p-4 text-white">
          <dt className="text-xs text-[#9AA3AE]">Zinq {band.name}</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-[#E8693A]">
            {usd(ours)}
            <span className="text-sm font-medium text-white/70">{t("perMonth")}</span>
          </dd>
        </div>
      </dl>

      <p className="mt-4 text-sm text-[#11151B]" aria-live="polite">
        {saved > 0 ? (
          <>
            {t("youKeepPrefix")} <strong className="font-semibold">{usd(saved)}</strong> {t("youKeepSuffix")}
            {people < band.max && (
              <span className="text-[#5A6370]">
                {" "}
                {t("hireMore", { count: band.max - people, price: usd(ours) })}
              </span>
            )}
          </>
        ) : (
          <span className="text-[#5A6370]">{t("soloCovers", { price: usd(ours) })}</span>
        )}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Product tour: real screenshots                                     */
/* ------------------------------------------------------------------ */

export function ProductTour() {
  const t = useTranslations("marketing.interactive");
  const tour = [
    {
      id: "admin",
      label: t("tourAdminLabel"),
      src: "/screens/admin-mailboxes-2.webp",
      alt: t("tourAdminAlt"),
      note: t("tourAdminNote"),
    },
    {
      id: "dns",
      label: t("tourDnsLabel"),
      src: "/screens/admin-dns-2.webp",
      alt: t("tourDnsAlt"),
      note: t("tourDnsNote"),
    },
    {
      id: "dark",
      label: t("tourDarkLabel"),
      src: "/screens/webmail-dark-3.webp",
      alt: t("tourDarkAlt"),
      note: t("tourDarkNote"),
    },
  ] as const;

  const [active, setActive] = useState<(typeof tour)[number]["id"]>("admin");
  const current = tour.find((item) => item.id === active)!;

  return (
    <div>
      <div
        role="tablist"
        aria-label={t("tourLabel")}
        className="flex flex-wrap items-center gap-1.5"
      >
        {tour.map((item) => (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={item.id === active}
            onClick={() => setActive(item.id)}
            className={`rounded-full px-4 py-2 text-sm font-medium transition cursor-pointer ${
              item.id === active
                ? "mk-btn-primary text-white"
                : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
            }`}
          >
            {item.label}
          </button>
        ))}
        <span className="ms-auto hidden text-sm text-[#4B5563] lg:block">{current.note}</span>
      </div>

      <div className="mt-5 overflow-hidden rounded-3xl mk-card bg-white">
        <div className="relative aspect-[16/10] bg-[#F8F9FB]">
          {tour.map((item, i) => (
            <Image
              key={item.id}
              src={item.src}
              alt={item.alt}
              fill
              sizes="(min-width: 1200px) 1150px, 100vw"
              priority={i === 0}
              className={`object-cover object-top transition-opacity duration-200 ${
                item.id === active ? "opacity-100" : "opacity-0"
              }`}
            />
          ))}
        </div>
      </div>
      <p className="mt-3 text-sm text-[#4B5563] lg:hidden">{current.note}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cost chart: per-seat line vs flat bands                             */
/* ------------------------------------------------------------------ */

export function CostChart() {
  const t = useTranslations("marketing.interactive");
  const MAX = 60;
  const W = 640;
  const H = 300;
  const PAD = { l: 48, r: 16, t: 16, b: 32 };
  const yMax = MAX * BENCHMARK_PER_SEAT;
  const x = (p: number) => PAD.l + ((p - 1) / (MAX - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - (v / yMax) * (H - PAD.t - PAD.b);
  const [hover, setHover] = useState(25);

  const seatPath = `M${x(1)},${y(BENCHMARK_PER_SEAT)} L${x(MAX)},${y(MAX * BENCHMARK_PER_SEAT)}`;
  const flatPath = useMemo(() => {
    let d = "";
    for (let p = 1; p <= MAX; p++) {
      const v = bandFor(p).yearly;
      d += p === 1 ? `M${x(p)},${y(v)}` : ` L${x(p)},${y(bandFor(p - 1).yearly)} L${x(p)},${y(v)}`;
    }
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const theirs = hover * BENCHMARK_PER_SEAT;
  const ours = bandFor(hover).yearly;

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const p = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (MAX - 1) + 1);
    setHover(Math.min(MAX, Math.max(1, p)));
  }

  return (
    <figure className="rounded-[20px] border border-[#E3E6DE] bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <figcaption className="text-sm text-[#5A6370]">
          {t("chartCaption")}
        </figcaption>
        <div className="flex gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-[#5A6370]">
            <span className="h-0.5 w-4 bg-[#9AA3AE]" /> {t("chartPerSeat")}
          </span>
          <span className="flex items-center gap-1.5 text-[#11151B]">
            <span className="h-1 w-4 rounded bg-[#11151B]" /> {t("chartZinq")}
          </span>
        </div>
      </div>

      <div dir="ltr">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-4 w-full touch-none select-none"
        onPointerMove={onMove}
        onPointerDown={onMove}
        role="img"
        aria-label={t("chartAria", { people: hover, theirs: usd(theirs), ours: usd(ours) })}
      >
        {[0, 100, 200, 300, 400].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="#E3E6DE" />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#5A6370">
              ${v}
            </text>
          </g>
        ))}
        {[1, 15, 30, 45, 60].map((p) => (
          <text key={p} x={x(p)} y={H - 10} textAnchor="middle" fontSize="11" fill="#5A6370">
            {p}
          </text>
        ))}
        <path
          d={`${seatPath} L${x(MAX)},${y(bandFor(MAX).yearly)} L${x(1)},${y(bandFor(1).yearly)} Z`}
          fill="#E8693A"
          opacity="0.18"
        />
        <path d={seatPath} stroke="#9AA3AE" strokeWidth="2" fill="none" />
        <path d={flatPath} stroke="#11151B" strokeWidth="3" fill="none" strokeLinejoin="round" />
        <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="#11151B" strokeDasharray="3 4" />
        <circle cx={x(hover)} cy={y(theirs)} r="5" fill="#fff" stroke="#9AA3AE" strokeWidth="2" />
        <circle cx={x(hover)} cy={y(ours)} r="6" fill="#E8693A" stroke="#11151B" strokeWidth="2" />
      </svg>
      </div>

      <div className="mt-2 grid grid-cols-3 gap-3 border-t border-[#E3E6DE] pt-4 text-sm">
        <div>
          <div className="text-xs text-[#5A6370]">{t("chartTeamSize")}</div>
          <div className="font-display text-xl font-bold tabular-nums">{t("chartPeople", { count: hover })}</div>
        </div>
        <div>
          <div className="text-xs text-[#5A6370]">{t("chartColPerSeat")}</div>
          <div className="font-display text-xl font-bold tabular-nums text-[#5A6370]">{usd(theirs)}</div>
        </div>
        <div>
          <div className="text-xs text-[#5A6370]">{t("chartColZinq")}</div>
          <div className="font-display text-xl font-bold tabular-nums">{usd(ours)}</div>
        </div>
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Free address claim                                                  */
/* ------------------------------------------------------------------ */

export function HandleClaim() {
  const locale = useLocale() as Locale;
  const t = useTranslations("marketing.interactive");
  const [name, setName] = useState("");
  const [domain, setDomain] = useState<FreeDomain>("zinqmail.app");
  const [avail, setAvail] = useState<boolean | null>(null);
  const clean = name.trim().toLowerCase();
  const valid = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(clean);

  useEffect(() => {
    if (!valid) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/free/signup?username=${encodeURIComponent(clean)}`, {
          signal: ctrl.signal,
        });
        if (res.ok) {
          const data = await res.json();
          setAvail(typeof data.available === "boolean" ? data.available : null);
        }
      } catch {
        /* offline or aborted: just show the preview */
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [clean, valid]);

  const shown = valid ? avail : null;

  return (
    <form
      action={localePath("/free", locale)}
      method="get"
      className="min-w-0 rounded-2xl bg-white p-5 text-[#111827] sm:p-6"
    >
      <input type="hidden" name="d" value={domain} />
      <label htmlFor="free-handle" className="text-sm font-medium">
        {t("pickName")}
      </label>
      <div dir="ltr" className="mt-2 flex items-stretch overflow-hidden rounded-xl border border-[#E5E7EB] focus-within:border-[#C94A1E] focus-within:ring-[3px] focus-within:ring-[rgba(201,74,30,0.18)]">
        <input
          id="free-handle"
          name="u"
          value={name}
          onChange={(e) => {
            setName(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""));
            setAvail(null);
          }}
          placeholder={t("namePlaceholder")}
          autoComplete="off"
          spellCheck={false}
          maxLength={32}
          className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm outline-none focus-visible:outline-none"
        />
        <span className="flex shrink-0 items-center bg-[#F8F9FB] px-3 text-sm text-[#4B5563] sm:px-3.5">
          @{domain}
        </span>
      </div>

      <ul className="mt-4 space-y-2 text-sm">
        {FREE_DOMAINS.map((d) => (
          <li key={d}>
            <button
              type="button"
              onClick={() => setDomain(d)}
              aria-pressed={domain === d}
              className="flex w-full items-center justify-between gap-3 text-start cursor-pointer"
            >
              <span dir="ltr" className="truncate">
                <span
                  className={`mr-2 inline-block h-2.5 w-2.5 rounded-full border ${
                    domain === d ? "border-[#C94A1E] bg-[#C94A1E]" : "border-[#9CA3AF] bg-transparent"
                  }`}
                />
                {clean || t("namePlaceholder")}
                <span className="text-[#6B7280]">@{d}</span>
              </span>
              <span
                className={`shrink-0 text-xs ${
                  shown === false ? "text-[#C0262D]" : "text-[#6B7280]"
                }`}
              >
                {shown === false ? t("taken") : domain === d ? t("yourAddress") : t("heldForYou")}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <button
        type="submit"
        disabled={shown === false}
        className="mt-5 flex h-10 w-full items-center justify-center rounded-full mk-btn-primary text-sm font-medium text-white transition disabled:opacity-50 cursor-pointer"
      >
        {t("claimAddress")}
      </button>
      <p className="mt-3 text-center text-xs text-[#6B7280]">
        {t("claimFootnote")}
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Pricing snapshot                                                    */
/* ------------------------------------------------------------------ */

export function PricingSnapshot({ showFree = true }: { showFree?: boolean }) {
  const locale = useLocale() as Locale;
  const t = useTranslations("marketing.interactive");
  const [billing, setBilling] = useState<"yearly" | "monthly">("yearly");
  const plans = BANDS.slice(0, 3);

  const planNotes: Record<string, string[]> = {
    solo: [t("soloFeat1"), t("soloFeat2"), t("soloFeat3")],
    team: [t("teamFeat1"), t("teamFeat2"), t("teamFeat3")],
    business: [t("businessFeat1"), t("businessFeat2"), t("businessFeat3")],
  };

  return (
    <div>
      <div className="inline-flex rounded-full border border-[#E5E7EB] bg-white p-1 text-sm">
        {(["yearly", "monthly"] as const).map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => setBilling(b)}
            aria-pressed={billing === b}
            className={`rounded-full px-3.5 py-1.5 font-medium transition cursor-pointer ${
              billing === b ? "bg-[#F3F4F6] text-[#111827]" : "text-[#6B7280] hover:text-[#111827]"
            }`}
          >
            {b === "yearly" ? t("billedYearly") : t("billedMonthly")}
          </button>
        ))}
      </div>

      <div className={`mt-6 grid gap-4 sm:grid-cols-2 ${showFree ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {showFree && (
          <div className="flex flex-col rounded-3xl mk-card bg-white p-6">
            <div className="text-sm font-semibold text-[#111827]">{t("freeTitle")}</div>
            <div className="mt-1 text-xs text-[#6B7280]">{t("freeSubtitle")}</div>
            <div className="mt-5 text-4xl font-semibold tabular-nums text-[#111827]">$0</div>
            <div className="text-xs text-[#6B7280]">{t("forever")}</div>
            <ul className="mt-5 flex-1 space-y-2 text-sm text-[#4B5563]">
              {[t("freeFeat1"), t("freeFeat2"), t("freeFeat3")].map((f) => (
                <li key={f} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#6B7280]" />
                  {f}
                </li>
              ))}
            </ul>
            <Link
              href={localePath("/free", locale)}
              prefetch={false}
              className="mt-6 rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-center text-sm font-medium text-[#111827] transition hover:bg-[#F8F9FB]"
            >
              {t("freeCta")}
            </Link>
          </div>
        )}

        {plans.map((p) => {
          const featured = p.id === "team";
          const price = billing === "yearly" ? p.yearly : p.monthly;
          return (
            <div
              key={p.id}
              className={`flex flex-col rounded-3xl bg-white p-6 ${
                featured ? "mk-card-featured" : "mk-card"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#111827]">{p.name}</span>
                {featured && (
                  <span className="text-[12px] font-medium text-[#B4481C]">
                    {t("mostTeams")}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-[#6B7280]">
                {t("upToMailboxes", { count: p.max })}
              </div>
              <div className="mt-5 text-4xl font-semibold tabular-nums text-[#111827]">
                ${price}
                <span className="text-base font-medium text-[#6B7280]">
                  {t("perMonth")}
                </span>
              </div>
              <div className="text-xs text-[#6B7280]">
                {t("wholeTeamStorage", { storage: p.storage })}
              </div>
              <ul className="mt-5 flex-1 space-y-2 text-sm text-[#4B5563]">
                {planNotes[p.id].map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#6B7280]" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href={localePath(`/signup?plan=${p.id}`, locale)}
                className={`mt-6 rounded-full px-4 py-2.5 text-center text-sm font-medium transition ${
                  featured
                    ? "mk-btn-primary text-white"
                    : "border border-[#E5E7EB] bg-white text-[#111827] hover:bg-[#F8F9FB]"
                }`}
              >
                {t("startTrial14")}
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small helper used in the comparison table                           */
/* ------------------------------------------------------------------ */

export function Yes({ dark = false }: { dark?: boolean }) {
  const t = useTranslations("marketing.interactive");
  return <Check aria-label={t("yes")} className={`h-4 w-4 ${dark ? "text-[#E8693A]" : "text-[#B4481C]"}`} />;
}

export function No() {
  const t = useTranslations("marketing.interactive");
  return <X aria-label={t("no")} className="h-4 w-4 text-[#9AA3AE]" />;
}
