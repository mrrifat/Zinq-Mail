"use client";

import { use, useEffect, useMemo, useState } from "react";
import { CalendarCheck, Clock } from "lucide-react";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { bookingIcs, googleCalendarUrl } from "@/lib/calendar/booking-links";
import { SITE_URL } from "@/lib/marketing/site";
import { CompanyLogo } from "@/components/CompanyLogo";
import type { CompanyBranding } from "@/lib/company-look";

interface PageInfo {
  title: string;
  ownerName: string;
  durationMin: number;
  timezone: string;
  intro?: string;
  slug?: string;
  slots: string[];
  companyBranding?: CompanyBranding | null;
}

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function BookPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [missing, setMissing] = useState("");
  const [day, setDay] = useState("");
  const [slot, setSlot] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [booked, setBooked] = useState("");
  const [bookedEnd, setBookedEnd] = useState("");

  useEffect(() => {
    applyZinqTheme(resolveActiveTheme(), { persist: false });
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/booking/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!active) return;
        if (!r.ok) return setMissing(d?.error || "This booking page isn't available.");
        setInfo(d);
        // An old link name: show the page's current link in the address bar.
        if (d.slug && d.slug !== slug.toLowerCase()) window.history.replaceState(null, "", `/book/${d.slug}`);
        if (d.slots?.[0]) setDay(dayKey(d.slots[0]));
      })
      .catch(() => active && setMissing("Could not load this page. Check your connection and try again."));
    return () => {
      active = false;
    };
  }, [slug]);

  // Times are shown in the visitor's own time zone.
  const days = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of info?.slots || []) {
      const k = dayKey(s);
      map.set(k, [...(map.get(k) || []), s]);
    }
    return map;
  }, [info]);
  const myZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const fmtLong = (iso: string) =>
    new Date(iso).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(`/api/booking/${encodeURIComponent(slug)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startAt: slot, name, email, note }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setError(data?.error || "Could not book that time. Please try again.");
      if (res?.status === 409) {
        // Someone took it: drop it from the list.
        setInfo((prev) => (prev ? { ...prev, slots: prev.slots.filter((s) => s !== slot) } : prev));
        setSlot("");
      }
      return;
    }
    setBookedEnd(data.endAt || "");
    setBooked(data.startAt);
  }

  const meetingTitle = info ? `${info.title} with ${info.ownerName}` : "";
  const meetingEnd = bookedEnd || (booked && info ? new Date(new Date(booked).getTime() + info.durationMin * 60_000).toISOString() : "");
  function downloadIcs() {
    const blob = new Blob([bookingIcs(meetingTitle, booked, meetingEnd, "Booked with Zinq Mail")], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "meeting.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const fieldCls =
    "h-10 w-full rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] zinq-input-focus";
  const card = "rounded-3xl bg-[var(--env-card-bg)] p-5 sm:p-6 sl-shadow-soft";

  return (
    <div style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }} className="min-h-screen">
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-8 sm:py-12">
        {info?.companyBranding?.logoUrl ? (
          <CompanyLogo branding={info.companyBranding} />
        ) : info || missing ? (
          <a href={SITE_URL} className="inline-block rounded-md" aria-label="Zinq Mail home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/zinq-logo.svg" alt="Zinq Mail" width={296} height={72} className="h-6 w-auto dark:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/zinq-logo-dark.svg" alt="Zinq Mail" width={296} height={72} className="hidden h-6 w-auto dark:block" />
          </a>
        ) : (
          <div className="h-6" />
        )}

        {missing ? (
          <div className={card}>
            <h1 className="text-lg font-semibold">Booking page not available</h1>
            <p className="mt-1 text-sm text-[var(--env-muted)]">{missing}</p>
          </div>
        ) : !info ? (
          <div className={`${card} text-sm text-[var(--env-muted)]`}>Loading free times...</div>
        ) : booked ? (
          <div className={card}>
            <CalendarCheck className="h-7 w-7 text-[var(--env-accent-ink)]" />
            <h1 className="mt-3 text-xl font-semibold tracking-tight">You&apos;re booked</h1>
            <p className="mt-1 text-sm text-[var(--env-muted)]">
              {info.title} with {info.ownerName}, {fmtLong(booked)} ({myZone}). {info.ownerName} has it in their calendar,
              and we&apos;ve emailed you the details.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a
                href={googleCalendarUrl(meetingTitle, booked, meetingEnd, "Booked with Zinq Mail")}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold sl-btn-primary"
              >
                Add to Google Calendar
              </a>
              <button
                type="button"
                onClick={downloadIcs}
                className="inline-flex h-10 items-center rounded-full border border-[var(--env-card-border)] px-5 text-sm font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                Download calendar file
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={card}>
              <h1 className="text-xl font-semibold tracking-tight">{info.title}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--env-muted)]">
                <span>with {info.ownerName}</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {info.durationMin} minutes
                </span>
                <span>Times shown in {myZone}</span>
              </p>
              {info.intro && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{info.intro}</p>}
            </div>

            {days.size === 0 ? (
              <div className={`${card} text-sm text-[var(--env-muted)]`}>There are no free times right now. Please check back later.</div>
            ) : (
              <div className={card}>
                <h2 className="text-sm font-semibold">Pick a day</h2>
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                  {[...days.keys()].map((k) => {
                    const d = new Date(`${k}T12:00:00`);
                    const on = k === day;
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setDay(k);
                          setSlot("");
                        }}
                        className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border text-xs cursor-pointer transition-colors ${
                          on
                            ? "border-transparent bg-[var(--env-accent)] font-semibold text-[var(--env-on-accent)]"
                            : "border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
                        }`}
                      >
                        <span>{d.toLocaleDateString(undefined, { weekday: "short" })}</span>
                        <span className="text-base font-semibold">{d.getDate()}</span>
                        <span className={on ? "" : "text-[var(--env-muted)]"}>{d.toLocaleDateString(undefined, { month: "short" })}</span>
                      </button>
                    );
                  })}
                </div>

                <h2 className="mt-5 text-sm font-semibold">Pick a time</h2>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {(days.get(day) || []).map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={s === slot}
                      onClick={() => setSlot(s)}
                      className={`h-10 rounded-full border text-sm tabular-nums cursor-pointer transition-colors ${
                        s === slot
                          ? "border-transparent bg-[var(--env-accent)] font-semibold text-[var(--env-on-accent)]"
                          : "border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
                      }`}
                    >
                      {fmtTime(s)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {slot && (
              <form onSubmit={submit} className={`${card} space-y-3`}>
                <h2 className="text-sm font-semibold">Your details for {fmtLong(slot)}</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="book-name" className="mb-1 block text-xs font-medium text-[var(--env-muted)]">
                      Your name
                    </label>
                    <input id="book-name" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={fieldCls} />
                  </div>
                  <div>
                    <label htmlFor="book-email" className="mb-1 block text-xs font-medium text-[var(--env-muted)]">
                      Your email
                    </label>
                    <input id="book-email" type="email" required maxLength={200} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={fieldCls} />
                  </div>
                </div>
                <div>
                  <label htmlFor="book-note" className="mb-1 block text-xs font-medium text-[var(--env-muted)]">
                    Anything they should know (optional)
                  </label>
                  <textarea
                    id="book-note"
                    maxLength={500}
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className={`${fieldCls} h-auto py-2`}
                  />
                </div>
                {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
                <button type="submit" disabled={busy} className="inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold sl-btn-primary disabled:opacity-50">
                  {busy ? "Booking" : "Book this time"}
                </button>
              </form>
            )}
            {!slot && error && <p className="px-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
          </>
        )}

        <p className="px-1 pt-2 text-center text-xs text-[var(--env-muted)]">
          Scheduling by{" "}
          <a href={SITE_URL} className="font-medium text-[var(--env-text)] underline-offset-2 hover:underline">
            Zinq Mail
          </a>
          , private email with a calendar and your own booking page.
        </p>
      </main>
    </div>
  );
}
