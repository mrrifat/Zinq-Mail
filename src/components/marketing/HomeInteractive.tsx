"use client";

import Image from "next/image";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Minus, Plus, X } from "lucide-react";
import { FREE_DOMAINS, type FreeDomain } from "@/lib/free/constants";

/* ------------------------------------------------------------------ */
/* Pricing data (mirrors src/lib/cloud/plans.ts)                       */
/* ------------------------------------------------------------------ */

export const BANDS = [
  { id: "solo", name: "Solo", max: 3, yearly: 4, monthly: 5, storage: "15 GB" },
  { id: "team", name: "Team", max: 15, yearly: 19, monthly: 24, storage: "150 GB" },
  { id: "business", name: "Business", max: 50, yearly: 49, monthly: 59, storage: "750 GB" },
  { id: "scale", name: "Scale", max: 200, yearly: 149, monthly: 179, storage: "4 TB" },
] as const;

// Google Workspace Business Starter, US list price, annual plan.
export const GWS_PER_SEAT = 7;

function bandFor(people: number) {
  return BANDS.find((b) => people <= b.max) ?? BANDS[BANDS.length - 1];
}

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/* ------------------------------------------------------------------ */
/* Hero: live seat counter                                             */
/* ------------------------------------------------------------------ */

export function SeatCounter() {
  const [people, setPeople] = useState(25);
  const band = bandFor(people);
  const theirs = people * GWS_PER_SEAT;
  const ours = band.yearly;
  const saved = Math.max(0, (theirs - ours) * 12);

  const step = (d: number) => setPeople((p) => Math.min(200, Math.max(1, p + d)));

  return (
    <div className="rounded-[20px] border border-[#11151B] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <label htmlFor="hero-people" className="text-sm font-medium text-[#11151B]">
          People on your team
        </label>
        <div className="flex items-center gap-1 rounded-full border border-[#E3E6DE] bg-[#F7F8F4] p-1">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Remove one person"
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
            aria-label="Add one person"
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
        aria-label="Team size"
        className="zinq-range mt-5 w-full"
      />

      <dl className="mt-5 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-[#F7F8F4] p-4">
          <dt className="text-xs text-[#5A6370]">Google Workspace Starter</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-[#5A6370]">
            <s className="decoration-[#11151B]/35 decoration-2">{usd(theirs)}</s>
            <span className="text-sm font-medium">/mo</span>
          </dd>
        </div>
        <div className="rounded-xl bg-[#11151B] p-4 text-white">
          <dt className="text-xs text-[#9AA3AE]">Zinq {band.name}</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-[#E8693A]">
            {usd(ours)}
            <span className="text-sm font-medium text-white/70">/mo</span>
          </dd>
        </div>
      </dl>

      <p className="mt-4 text-sm text-[#11151B]" aria-live="polite">
        {saved > 0 ? (
          <>
            You keep <strong className="font-semibold">{usd(saved)}</strong> a year.
            {people < band.max && (
              <span className="text-[#5A6370]">
                {" "}
                Hire {band.max - people} more and the price stays {usd(ours)}.
              </span>
            )}
          </>
        ) : (
          <span className="text-[#5A6370]">Solo covers up to 3 mailboxes for {usd(ours)}/mo.</span>
        )}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Product tour: real screenshots                                     */
/* ------------------------------------------------------------------ */

const TOUR = [
  {
    id: "inbox",
    label: "Inbox",
    src: "/screens/webmail-inbox.webp",
    alt: "Zinq Mail webmail inbox with an open message and smart replies",
    note: "Fast webmail with verified-sender badges, smart replies, snooze and labels.",
  },
  {
    id: "admin",
    label: "Admin console",
    src: "/screens/admin-mailboxes.webp",
    alt: "Zinq Mail admin console listing 12 mailboxes on one flat plan",
    note: "Create a mailbox in ten seconds. There is no seat counter to watch.",
  },
  {
    id: "dns",
    label: "Domain setup",
    src: "/screens/admin-dns.webp",
    alt: "Zinq Mail domain setup screen with a verified domain and three DNS setup options",
    note: "We add the DNS records for you, send a link to your web person, or you copy them.",
  },
  {
    id: "dark",
    label: "Dark mode",
    src: "/screens/webmail-dark.webp",
    alt: "Zinq Mail webmail in dark mode",
    note: "Light and dark themes, keyboard shortcuts, and search with from:, has:attachment and dates.",
  },
] as const;

export function ProductTour() {
  const [active, setActive] = useState<(typeof TOUR)[number]["id"]>("inbox");
  const current = TOUR.find((t) => t.id === active)!;

  return (
    <div>
      <div
        role="tablist"
        aria-label="Product screenshots"
        className="flex flex-wrap items-center gap-1.5"
      >
        {TOUR.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={t.id === active}
            onClick={() => setActive(t.id)}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              t.id === active
                ? "bg-[#E8693A] text-[#11151B]"
                : "text-[#9AA3AE] hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
        <span className="ml-auto hidden text-sm text-[#9AA3AE] lg:block">{current.note}</span>
      </div>

      <div className="mt-5 overflow-hidden rounded-[18px] border border-white/10 bg-[#1B222B]">
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <span className="mx-auto rounded-md bg-white/[0.06] px-3 py-0.5 font-mono text-[11px] text-[#9AA3AE]">
            {active === "admin" || active === "dns" ? "console.acme.studio" : "mail.acme.studio"}
          </span>
        </div>
        <div className="relative aspect-[16/10] bg-[#F7F8F4]">
          {TOUR.map((t, i) => (
            <Image
              key={t.id}
              src={t.src}
              alt={t.alt}
              fill
              sizes="(min-width: 1200px) 1150px, 100vw"
              priority={i === 0}
              className={`object-cover object-top transition-opacity duration-300 ${
                t.id === active ? "opacity-100" : "opacity-0"
              }`}
            />
          ))}
        </div>
      </div>
      <p className="mt-3 text-sm text-[#9AA3AE] lg:hidden">{current.note}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cost chart: per-seat line vs flat bands                             */
/* ------------------------------------------------------------------ */

export function CostChart() {
  const MAX = 60;
  const W = 640;
  const H = 300;
  const PAD = { l: 48, r: 16, t: 16, b: 32 };
  const yMax = MAX * GWS_PER_SEAT;
  const x = (p: number) => PAD.l + ((p - 1) / (MAX - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - (v / yMax) * (H - PAD.t - PAD.b);
  const [hover, setHover] = useState(32);

  const seatPath = `M${x(1)},${y(GWS_PER_SEAT)} L${x(MAX)},${y(MAX * GWS_PER_SEAT)}`;
  const flatPath = useMemo(() => {
    let d = "";
    for (let p = 1; p <= MAX; p++) {
      const v = bandFor(p).yearly;
      d += p === 1 ? `M${x(p)},${y(v)}` : ` L${x(p)},${y(bandFor(p - 1).yearly)} L${x(p)},${y(v)}`;
    }
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const theirs = hover * GWS_PER_SEAT;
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
          Monthly bill as your team grows. Move across the chart.
        </figcaption>
        <div className="flex gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-[#5A6370]">
            <span className="h-0.5 w-4 bg-[#9AA3AE]" /> Per-seat ($7/person)
          </span>
          <span className="flex items-center gap-1.5 text-[#11151B]">
            <span className="h-1 w-4 rounded bg-[#11151B]" /> Zinq flat price
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-4 w-full touch-none select-none"
        onPointerMove={onMove}
        onPointerDown={onMove}
        role="img"
        aria-label={`At ${hover} people, per-seat pricing costs ${usd(theirs)} a month; Zinq costs ${usd(ours)}.`}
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

      <div className="mt-2 grid grid-cols-3 gap-3 border-t border-[#E3E6DE] pt-4 text-sm">
        <div>
          <div className="text-xs text-[#5A6370]">Team size</div>
          <div className="font-display text-xl font-bold tabular-nums">{hover} people</div>
        </div>
        <div>
          <div className="text-xs text-[#5A6370]">Per-seat</div>
          <div className="font-display text-xl font-bold tabular-nums text-[#5A6370]">{usd(theirs)}</div>
        </div>
        <div>
          <div className="text-xs text-[#5A6370]">Zinq</div>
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
  const [name, setName] = useState("");
  const [domain, setDomain] = useState<FreeDomain>("zinqmail.app");
  const [avail, setAvail] = useState<boolean | null>(null);
  const clean = name.trim().toLowerCase();
  const valid = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(clean);

  useEffect(() => {
    if (!valid) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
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
      clearTimeout(t);
      ctrl.abort();
    };
  }, [clean, valid]);

  const shown = valid ? avail : null;

  return (
    <form
      action="/free"
      method="get"
      className="min-w-0 rounded-[20px] bg-white p-5 text-[#11151B] sm:p-6"
    >
      <input type="hidden" name="d" value={domain} />
      <label htmlFor="free-handle" className="text-sm font-medium">
        Pick your name
      </label>
      <div className="mt-2 flex items-stretch overflow-hidden rounded-xl border border-[#11151B] focus-within:ring-4 focus-within:ring-[#E8693A]/60">
        <input
          id="free-handle"
          name="u"
          value={name}
          onChange={(e) => {
            setName(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""));
            setAvail(null);
          }}
          placeholder="yourname"
          autoComplete="off"
          spellCheck={false}
          maxLength={32}
          className="min-w-0 flex-1 bg-transparent px-4 py-3 font-mono text-base outline-none"
        />
        <span className="flex shrink-0 items-center bg-[#F7F8F4] px-3 font-mono text-sm text-[#5A6370] sm:px-4">
          @{domain}
        </span>
      </div>

      <ul className="mt-4 space-y-2 font-mono text-sm">
        {FREE_DOMAINS.map((d) => (
          <li key={d}>
            <button
              type="button"
              onClick={() => setDomain(d)}
              aria-pressed={domain === d}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span className="truncate">
                <span
                  className={`mr-2 inline-block h-2.5 w-2.5 rounded-full border border-[#11151B] ${
                    domain === d ? "bg-[#E8693A]" : "bg-transparent"
                  }`}
                />
                {clean || "yourname"}
                <span className="text-[#5A6370]">@{d}</span>
              </span>
              <span
                className={`shrink-0 text-xs font-sans ${
                  shown === false ? "text-[#B42318]" : "text-[#5A6370]"
                }`}
              >
                {shown === false ? "taken" : domain === d ? "your address" : "held for you"}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <button
        type="submit"
        disabled={shown === false}
        className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#E8693A] text-sm font-semibold text-[#11151B] transition hover:brightness-95 disabled:opacity-50"
      >
        Claim it free
        <ArrowRight className="h-4 w-4" />
      </button>
      <p className="mt-3 text-center text-xs text-[#5A6370]">
        No card. No ads. 1 GB. The same name on the other domain is held so nobody else can take it.
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Pricing snapshot                                                    */
/* ------------------------------------------------------------------ */

const PLAN_NOTES: Record<string, string[]> = {
  solo: ["1 custom domain", "Unlimited aliases", "Webmail plus any mail app"],
  team: ["3 custom domains", "Shared inboxes like support@", "Import from Gmail and Outlook"],
  business: ["Unlimited domains", "Shared inboxes and groups", "Bulk mailbox import from CSV"],
};

export function PricingSnapshot({ showFree = true }: { showFree?: boolean }) {
  const [billing, setBilling] = useState<"yearly" | "monthly">("yearly");
  const plans = BANDS.slice(0, 3);

  return (
    <div>
      <div className="inline-flex rounded-full border border-[#E3E6DE] bg-white p-1 text-sm">
        {(["yearly", "monthly"] as const).map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => setBilling(b)}
            aria-pressed={billing === b}
            className={`rounded-full px-4 py-1.5 font-medium transition ${
              billing === b ? "bg-[#11151B] text-white" : "text-[#5A6370] hover:text-[#11151B]"
            }`}
          >
            {b === "yearly" ? "Billed yearly" : "Billed monthly"}
          </button>
        ))}
      </div>

      <div className={`mt-6 grid gap-4 ${showFree ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {showFree && (
        <div className="flex flex-col rounded-[20px] border border-[#E3E6DE] bg-white p-6">
          <div className="text-sm font-semibold">Free</div>
          <div className="mt-1 text-xs text-[#5A6370]">For one person</div>
          <div className="mt-5 font-display text-4xl font-bold">$0</div>
          <div className="text-xs text-[#5A6370]">forever</div>
          <ul className="mt-5 flex-1 space-y-2 text-sm">
            {["you@zinqmail.app or you@zinq.im", "1 GB storage", "The same name held on the other domain"].map((f) => (
              <li key={f} className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#B4481C]" />
                {f}
              </li>
            ))}
          </ul>
          <Link
            href="/free"
            prefetch={false}
            className="mt-6 rounded-full border border-[#11151B] px-4 py-2.5 text-center text-sm font-semibold transition hover:bg-[#11151B] hover:text-white"
          >
            Get a free address
          </Link>
        </div>
        )}

        {plans.map((p) => {
          const featured = p.id === "team";
          const price = billing === "yearly" ? p.yearly : p.monthly;
          return (
            <div
              key={p.id}
              className={`flex flex-col rounded-[20px] p-6 ${
                featured ? "bg-[#11151B] text-white" : "border border-[#E3E6DE] bg-white"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">{p.name}</span>
                {featured && (
                  <span className="rounded-full bg-[#E8693A] px-2.5 py-0.5 text-[11px] font-semibold text-[#11151B]">
                    Most teams
                  </span>
                )}
              </div>
              <div className={`mt-1 text-xs ${featured ? "text-[#9AA3AE]" : "text-[#5A6370]"}`}>
                Up to {p.max} mailboxes on your domain
              </div>
              <div className="mt-5 font-display text-4xl font-bold tabular-nums">
                ${price}
                <span className={`text-base font-medium ${featured ? "text-[#9AA3AE]" : "text-[#5A6370]"}`}>
                  /mo
                </span>
              </div>
              <div className={`text-xs ${featured ? "text-[#9AA3AE]" : "text-[#5A6370]"}`}>
                for the whole team · {p.storage} pooled
              </div>
              <ul className="mt-5 flex-1 space-y-2 text-sm">
                {PLAN_NOTES[p.id].map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className={`mt-0.5 h-4 w-4 shrink-0 ${featured ? "text-[#E8693A]" : "text-[#B4481C]"}`} />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href={`/signup?plan=${p.id}`}
                className={`mt-6 rounded-full px-4 py-2.5 text-center text-sm font-semibold transition ${
                  featured
                    ? "bg-[#E8693A] text-[#11151B] hover:brightness-95"
                    : "border border-[#11151B] hover:bg-[#11151B] hover:text-white"
                }`}
              >
                Start 14-day trial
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
  return <Check aria-label="Yes" className={`h-4 w-4 ${dark ? "text-[#E8693A]" : "text-[#B4481C]"}`} />;
}

export function No() {
  return <X aria-label="No" className="h-4 w-4 text-[#9AA3AE]" />;
}
