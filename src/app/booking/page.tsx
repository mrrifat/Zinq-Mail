"use client";

import { showDayTime, useDateDisplay } from "@/lib/date-display";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, Check, Copy, ExternalLink, Pencil, Plus, Trash2, Video, X } from "lucide-react";
import { composeUrl } from "@/lib/mail/mailto";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { VideoApps, videoResult } from "@/components/booking/VideoApps";
import { BookingTypeEditor, whereSummary, type BookingTypeView, type MeetingAppView } from "@/components/booking/BookingTypeEditor";
import { ZinqSelect } from "@/components/ZinqSelect";

interface Page {
  slug: string;
  enabled: boolean;
  title: string;
  durationMin: number;
  weekdays: number[];
  startMin: number;
  endMin: number;
  timezone: string;
  noticeHours: number;
  daysAhead: number;
  intro: string;
  bufferMin: number;
  daysOff: string[];
  hideBranding: boolean;
}

interface Plan {
  tier: "standard" | "extras";
  maxTypes: number;
  brandColour: boolean;
  hideZinqBranding: boolean;
}

interface Booking {
  id: string;
  startAt: string;
  endAt: string;
  name: string;
  email: string;
  note: string;
  typeTitle: string;
  location: string;
  answers: Array<{ label: string; value: string }>;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const fmtWhen = (iso: string) =>
  showDayTime(new Date(iso), { weekday: "short", day: "numeric", month: "short" }, { hour: "2-digit", minute: "2-digit" });

/** The booking page: your public link, the times people booked, and the hours they can book. */
export default function BookingPage() {
  useDateDisplay(true);
  const [loaded, setLoaded] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [reason, setReason] = useState("");
  const [durations, setDurations] = useState<number[]>([15, 30, 45, 60, 90]);
  const [buffers, setBuffers] = useState<number[]>([0, 5, 10, 15, 30]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [form, setForm] = useState<Page>({
    slug: "",
    enabled: true,
    title: "Meeting",
    durationMin: 30,
    weekdays: [1, 2, 3, 4, 5],
    startMin: 540,
    endMin: 1020,
    timezone: "UTC",
    noticeHours: 4,
    daysAhead: 14,
    intro: "",
    bufferMin: 0,
    daysOff: [],
    hideBranding: false,
  });
  const [types, setTypes] = useState<BookingTypeView[]>([]);
  const [apps, setApps] = useState<MeetingAppView[]>([]);
  const [videoNote, setVideoNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [maxQuestions, setMaxQuestions] = useState(5);
  const [editing, setEditing] = useState<BookingTypeView | "new" | null>(null);
  const [dayOff, setDayOff] = useState("");
  const [savedSlug, setSavedSlug] = useState("");
  const [slugNote, setSlugNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [cancelling, setCancelling] = useState("");

  useEffect(() => {
    applyZinqTheme(resolveActiveTheme());
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/calendar/booking", { cache: "no-store" })
      .then(async (r) => {
        if (!active) return;
        if (r.status === 401) return setSignedOut(true);
        const d = await r.json().catch(() => null);
        if (!d) return;
        setReason(d.allowed ? "" : d.reason || "Not available on this plan.");
        if (Array.isArray(d.durations)) setDurations(d.durations);
        if (Array.isArray(d.buffers)) setBuffers(d.buffers);
        setBookings(d.bookings || []);
        setTypes(d.types || []);
        setPlan(d.plan || null);
        setApps(d.meetingApps || []);
        // Back from Google or Zoom: say how it went, once.
        const note = videoResult(window.location.search);
        if (note) {
          setVideoNote(note);
          window.history.replaceState(null, "", "/booking");
        }
        if (d.maxQuestions) setMaxQuestions(d.maxQuestions);
        if (d.page) {
          setForm(d.page);
          setSavedSlug(d.page.slug);
        } else setForm((f) => ({ ...f, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }));
        setLoaded(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Tell people as they type whether the link name they want is free.
  useEffect(() => {
    const name = form.slug.trim().toLowerCase();
    if (!loaded || reason || !name || name === savedSlug) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlugNote("");
      return;
    }
    const timer = setTimeout(() => {
      fetch(`/api/calendar/booking?check=${encodeURIComponent(name)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => setSlugNote(d.available ? "This link name is free." : d.problem || "This link name can't be used."))
        .catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [form.slug, savedSlug, loaded, reason]);

  const set = (patch: Partial<Page>) => {
    setSaved(false);
    setForm((f) => ({ ...f, ...patch }));
  };
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const link = savedSlug ? `${origin}/book/${savedSlug}` : "";
  const [now] = useState(() => Date.now());
  const upcoming = useMemo(() => bookings.filter((b) => new Date(b.endAt).getTime() >= now), [bookings, now]);
  const past = useMemo(() => bookings.filter((b) => new Date(b.endAt).getTime() < now).reverse(), [bookings, now]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/calendar/booking", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, slug: form.slug.trim().toLowerCase() }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) return setError(data?.error || "Could not save.");
    setForm(data.page);
    setSavedSlug(data.page.slug);
    setSlugNote("");
    setSaved(true);
    const fresh = await fetch("/api/calendar/booking", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (fresh?.types) setTypes(fresh.types);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Could not copy. Select the link and copy it yourself.");
    }
  }

  async function cancel(b: Booking) {
    const future = new Date(b.startAt).getTime() > Date.now();
    const ask = future
      ? `Cancel the booking with ${b.name || "this person"}? We'll email them that it's cancelled.`
      : "Remove this past booking from your calendar?";
    if (!window.confirm(ask)) return;
    setCancelling(b.id);
    const res = await fetch(`/api/calendar/booking?id=${encodeURIComponent(b.id)}`, { method: "DELETE" }).catch(() => null);
    setCancelling("");
    if (!res?.ok) return setError("Could not cancel that booking. Please try again.");
    setBookings((list) => list.filter((x) => x.id !== b.id));
  }

  const fieldCls =
    "h-9 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-[13px] text-[var(--env-text)] zinq-input-focus";
  const labelCls = "mb-1 block text-xs font-medium text-[var(--env-muted)]";
  const card = "rounded-3xl bg-[var(--env-card-bg)] p-4 sm:p-5 sl-shadow-soft";

  // The first meeting type's name and length are also the page's own.
  function typesChanged(next: BookingTypeView[]) {
    setTypes(next);
    setEditing(null);
    if (next[0]) setForm((f) => ({ ...f, title: next[0].title, durationMin: next[0].durationMin }));
  }

  async function removeType(t: BookingTypeView) {
    if (!window.confirm(`Delete "${t.title}"? Its link stops working. Bookings already made stay in your calendar.`)) return;
    const res = await fetch(`/api/calendar/booking/types?id=${encodeURIComponent(t.id)}`, { method: "DELETE" }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) return setError(data?.error || "Could not delete it.");
    typesChanged(data.types);
  }

  function BookingRow({ b }: { b: Booking }) {
    return (
      <li className="flex items-start gap-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{fmtWhen(b.startAt)}</p>
          <p className="truncate text-xs text-[var(--env-muted)]">
            {b.name || "Someone"}
            {b.email && (
              <>
                {" · "}
                <a href={composeUrl(b.email)} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  {b.email}
                </a>
              </>
            )}
          </p>
          {(b.typeTitle || b.location) && (
            <p className="truncate text-xs text-[var(--env-muted)]">{[b.typeTitle, b.location].filter(Boolean).join(" · ")}</p>
          )}
          {b.answers.map((a) => (
            <p key={a.label} className="mt-0.5 line-clamp-2 text-xs text-[var(--env-muted)]">
              <span className="font-medium text-[var(--env-text)]">{a.label}:</span> {a.value}
            </p>
          ))}
          {b.note && <p className="mt-1 line-clamp-2 text-xs text-[var(--env-muted)]">{b.note}</p>}
        </div>
        <button
          type="button"
          disabled={cancelling === b.id}
          onClick={() => void cancel(b)}
          aria-label={`Cancel booking with ${b.name || "this person"}`}
          title="Cancel booking"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-red-600 cursor-pointer disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
      </li>
    );
  }

  return (
    <div style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }} className="min-h-screen">
      <header className="mx-auto flex h-14 max-w-3xl items-center gap-2.5 px-3 sm:px-6">
        <Link
          href="/"
          style={{ borderColor: "var(--env-card-border)" }}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium hover:bg-[var(--env-row-hover)] zinq-press"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Mail
        </Link>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-mark.svg" alt="" className="h-5 w-5 shrink-0 rounded-lg" />
        <h1 className="text-sm font-semibold tracking-[-0.01em]">Booking page</h1>
        <Link href="/calendar" className="ml-auto text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)]">
          Calendar
        </Link>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-3 pb-10 pt-2 sm:px-6">
        {signedOut ? (
          <div className={`${card} text-center text-sm`}>
            <p className="text-[var(--env-muted)]">Sign in to see your booking page.</p>
            <Link href="/" className="mt-3 inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold sl-btn-primary">
              Sign in
            </Link>
          </div>
        ) : !loaded ? (
          <div className={`${card} text-center text-xs text-[var(--env-muted)]`}>Loading...</div>
        ) : reason ? (
          <div className={card}>
            <CalendarClock className="h-6 w-6 text-[var(--env-accent-ink)]" />
            <p className="mt-2 text-sm">{reason}</p>
            <p className="mt-1 text-xs text-[var(--env-muted)]">
              Share one link and let people pick a free time. They only see which times are free, never your events.
            </p>
            <Link href="/settings?tab=addresses" className="mt-3 inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold sl-btn-primary">
              See plans
            </Link>
          </div>
        ) : (
          <>
            {link ? (
              <section className={card} aria-label="Your booking link">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">Your booking link</h2>
                  <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${form.enabled ? "bg-[var(--env-row-hover)] text-[var(--env-accent-ink)]" : "bg-[var(--env-row-hover)] text-[var(--env-muted)]"}`}>
                    {form.enabled ? "On" : "Off"}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2 rounded-2xl bg-[var(--env-row-hover)] px-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{link}</span>
                  <button type="button" onClick={() => void copy()} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-[var(--env-card-bg)] cursor-pointer">
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-[var(--env-card-bg)]">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open
                  </a>
                </div>
                {!form.enabled && <p className="mt-2 text-xs text-[var(--env-muted)]">The page is off, so nobody can book. Turn it on below.</p>}
              </section>
            ) : (
              <section className={card}>
                <CalendarClock className="h-6 w-6 text-[var(--env-accent-ink)]" />
                <h2 className="mt-2 text-sm font-semibold">Claim your booking page</h2>
                <p className="mt-0.5 text-xs text-[var(--env-muted)]">
                  Pick a link name, set your hours and share the link. People only see which times are free, never your events.
                </p>
              </section>
            )}

            {savedSlug && apps.length > 0 && (
              <section className={card} aria-label="Video meetings">
                <VideoApps apps={apps} note={videoNote} onChange={setApps} onNote={setVideoNote} />
              </section>
            )}

            {savedSlug && (
              <section className={card} aria-label="Meeting types">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">Meeting types</h2>
                  {plan && types.length < plan.maxTypes && !editing && (
                    <button
                      type="button"
                      onClick={() => setEditing("new")}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[var(--env-muted)]">
                  Each has its own link and length. With more than one, your main link lets people choose.
                  {plan && types.length >= plan.maxTypes && plan.tier === "standard" && " Your plan has up to 3. Business and up have more."}
                </p>
                <ul className="mt-2 divide-y divide-[var(--env-card-border)]">
                  {types.map((t) => (
                    <li key={t.id} className="flex items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-sm font-medium ${t.enabled ? "" : "text-[var(--env-muted)]"}`}>
                          {t.title}
                          {!t.enabled && " (off)"}
                        </p>
                        <p className="truncate font-mono text-xs text-[var(--env-muted)]">
                          {t.durationMin} min · /book/{savedSlug}/{t.slug}
                        </p>
                        {whereSummary(t, apps) ? (
                          <p className="truncate text-xs text-[var(--env-muted)]">
                            <Video className="mr-1 inline h-3 w-3 align-[-1px]" />
                            {whereSummary(t, apps)}
                          </p>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditing({ ...t, locationKind: "video" })}
                            className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                          >
                            <Video className="h-3 w-3" />
                            Add your Zoom or Google Meet link
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        title="Copy link"
                        aria-label={`Copy link to ${t.title}`}
                        onClick={() => void navigator.clipboard.writeText(`${origin}/book/${savedSlug}/${t.slug}`).catch(() => {})}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Change"
                        aria-label={`Change ${t.title}`}
                        onClick={() => setEditing(t)}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {types.length > 1 && (
                        <button
                          type="button"
                          title="Delete"
                          aria-label={`Delete ${t.title}`}
                          onClick={() => void removeType(t)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {editing && (
                  <BookingTypeEditor
                    key={editing === "new" ? "new" : editing.id}
                    type={editing === "new" ? null : editing}
                    durations={durations}
                    maxQuestions={maxQuestions}
                    pageSlug={savedSlug}
                    apps={apps}
                    onClose={() => setEditing(null)}
                    onSaved={typesChanged}
                  />
                )}
              </section>
            )}

            {savedSlug && (
              <section className={card} aria-label="Bookings">
                <h2 className="text-sm font-semibold">Upcoming bookings</h2>
                {upcoming.length === 0 ? (
                  <p className="mt-1 text-xs text-[var(--env-muted)]">Nobody has booked yet. New bookings show here and in your calendar.</p>
                ) : (
                  <ul className="divide-y divide-[var(--env-card-border)]">
                    {upcoming.map((b) => (
                      <BookingRow key={b.id} b={b} />
                    ))}
                  </ul>
                )}
                {past.length > 0 && (
                  <>
                    <button type="button" onClick={() => setShowPast((v) => !v)} className="mt-2 text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer">
                      {showPast ? "Hide past bookings" : `Show past bookings (${past.length})`}
                    </button>
                    {showPast && (
                      <ul className="divide-y divide-[var(--env-card-border)]">
                        {past.map((b) => (
                          <BookingRow key={b.id} b={b} />
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </section>
            )}

            <form onSubmit={save} className={`${card} space-y-4`}>
              <h2 className="text-sm font-semibold">Settings</h2>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--env-card-border)] px-3.5 py-3 text-sm font-medium">
                People can book times
                <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="h-4 w-4 accent-[var(--env-accent)]" />
              </label>

              <div>
                <label htmlFor="bk-slug" className={labelCls}>
                  Link name
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 font-mono text-xs text-[var(--env-muted)]">{origin.replace(/^https?:\/\//, "")}/book/</span>
                  <input
                    id="bk-slug"
                    value={form.slug}
                    maxLength={40}
                    placeholder="your-name"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                    className={`${fieldCls} min-w-0 flex-1 font-mono`}
                  />
                </div>
                <p className="mt-1 text-xs text-[var(--env-muted)]">
                  {slugNote ||
                    (savedSlug
                      ? "Change it any time. Links you shared before keep working."
                      : "Leave it empty for a random link that can't be guessed.")}
                </p>
              </div>

              {!savedSlug && <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
                <div>
                  <label htmlFor="bk-title" className={labelCls}>
                    Name of the meeting
                  </label>
                  <input id="bk-title" required maxLength={80} value={form.title} onChange={(e) => set({ title: e.target.value })} className={`${fieldCls} w-full`} />
                </div>
                <div>
                  <label htmlFor="bk-duration" className={labelCls}>
                    Length
                  </label>
                  <ZinqSelect
                    id="bk-duration"
                    size="field"
                    value={String(form.durationMin)}
                    onChange={(v) => set({ durationMin: Number(v) })}
                    options={durations.map((d) => ({ value: String(d), label: `${d} minutes` }))}
                  />
                </div>
              </div>}

              <div>
                <label htmlFor="bk-intro" className={labelCls}>
                  Welcome text (optional)
                </label>
                <textarea
                  id="bk-intro"
                  rows={2}
                  maxLength={300}
                  value={form.intro}
                  placeholder="What the meeting is for, or what to prepare."
                  onChange={(e) => set({ intro: e.target.value })}
                  className={`${fieldCls} h-auto w-full py-2`}
                />
              </div>

              <div>
                <span className={labelCls}>Days</span>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((d, i) => {
                    const on = form.weekdays.includes(i);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set({ weekdays: on ? form.weekdays.filter((x) => x !== i) : [...form.weekdays, i] })}
                        className={`h-8 rounded-full border px-3 text-xs cursor-pointer transition-colors ${
                          on
                            ? "border-transparent bg-[var(--env-accent)] font-semibold text-[var(--env-on-accent)]"
                            : "border-[var(--env-card-border)] text-[var(--env-muted)] hover:bg-[var(--env-row-hover)]"
                        }`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="bk-from" className={labelCls}>
                    From
                  </label>
                  <input id="bk-from" type="time" required value={toTime(form.startMin)} onChange={(e) => set({ startMin: toMin(e.target.value) })} className={`${fieldCls} w-full`} />
                </div>
                <div>
                  <label htmlFor="bk-to" className={labelCls}>
                    To
                  </label>
                  <input id="bk-to" type="time" required value={toTime(form.endMin)} onChange={(e) => set({ endMin: toMin(e.target.value) })} className={`${fieldCls} w-full`} />
                </div>
                <div>
                  <label htmlFor="bk-buffer" className={labelCls}>
                    Break between meetings
                  </label>
                  <ZinqSelect
                    id="bk-buffer"
                    size="field"
                    value={String(form.bufferMin)}
                    onChange={(v) => set({ bufferMin: Number(v) })}
                    options={buffers.map((b) => ({ value: String(b), label: b === 0 ? "None" : `${b} minutes` }))}
                  />
                </div>
                <div>
                  <label htmlFor="bk-notice" className={labelCls}>
                    Hours of notice you need
                  </label>
                  <input id="bk-notice" type="number" min={0} max={168} required value={form.noticeHours} onChange={(e) => set({ noticeHours: Number(e.target.value) })} className={`${fieldCls} w-full`} />
                </div>
                <div>
                  <label htmlFor="bk-ahead" className={labelCls}>
                    Days ahead people can book
                  </label>
                  <input id="bk-ahead" type="number" min={1} max={60} required value={form.daysAhead} onChange={(e) => set({ daysAhead: Number(e.target.value) })} className={`${fieldCls} w-full`} />
                </div>
              </div>
              <p className="text-xs text-[var(--env-muted)]">Hours are in {form.timezone}. Visitors see them in their own time zone.</p>

              <div>
                <span className={labelCls}>Days off</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {form.daysOff.map((d) => (
                    <span key={d} className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--env-row-hover)] pl-3 pr-1 text-xs">
                      {new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                      <button
                        type="button"
                        aria-label={`Remove day off ${d}`}
                        onClick={() => set({ daysOff: form.daysOff.filter((x) => x !== d) })}
                        className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--env-card-bg)] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  <input aria-label="Add a day off" type="date" value={dayOff} onChange={(e) => setDayOff(e.target.value)} className={`${fieldCls} w-40`} />
                  <button
                    type="button"
                    disabled={!dayOff}
                    onClick={() => {
                      set({ daysOff: [...new Set([...form.daysOff, dayOff])].sort() });
                      setDayOff("");
                    }}
                    className="inline-flex h-8 items-center rounded-full px-3 text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
                <p className="mt-1 text-xs text-[var(--env-muted)]">Nobody can book on these days, like holidays. Remember to save.</p>
              </div>

              <div className="rounded-2xl border border-[var(--env-card-border)] px-3.5 py-3">
                <label className={`flex items-center justify-between gap-3 text-sm font-medium ${plan?.hideZinqBranding ? "cursor-pointer" : "opacity-60"}`}>
                  Hide Zinq Mail on the page and in guest emails
                  <input
                    type="checkbox"
                    disabled={!plan?.hideZinqBranding}
                    checked={form.hideBranding && Boolean(plan?.hideZinqBranding)}
                    onChange={(e) => set({ hideBranding: e.target.checked })}
                    className="h-4 w-4 accent-[var(--env-accent)]"
                  />
                </label>
                <p className="mt-1 text-xs text-[var(--env-muted)]">
                  {plan?.tier === "extras"
                    ? "Your company logo and colour from Admin > Organisation show on the page."
                    : "Business and up: your company logo and colour on the page, and no Zinq Mail branding."}
                </p>
              </div>

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
              <div className="flex items-center justify-end gap-3">
                {saved && <span className="text-xs text-[var(--env-muted)]">Saved</span>}
                <button type="submit" disabled={busy} className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold sl-btn-primary disabled:opacity-50">
                  {busy ? "Saving" : savedSlug ? "Save" : "Claim booking page"}
                </button>
              </div>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
