"use client";

import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";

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
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Calendar > Booking page: set the hours people can book and share the link. */
export function BookingPageSettings({ onClose }: { onClose: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [reason, setReason] = useState("");
  const [durations, setDurations] = useState<number[]>([15, 30, 45, 60, 90]);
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
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/calendar/booking", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setReason(d.allowed ? "" : d.reason || "Not available on this plan.");
        if (Array.isArray(d.durations)) setDurations(d.durations);
        if (d.page) setForm(d.page);
        else setForm((f) => ({ ...f, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }));
        setLoaded(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (patch: Partial<Page>) => {
    setSaved(false);
    setForm((f) => ({ ...f, ...patch }));
  };
  const link = form.slug ? `${window.location.origin}/book/${form.slug}` : "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/calendar/booking", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) return setError(data?.error || "Could not save.");
    setForm(data.page);
    setSaved(true);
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

  const fieldCls =
    "h-9 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-[13px] text-[var(--env-text)] zinq-input-focus";
  const labelCls = "mb-1 block text-xs font-medium text-[var(--env-muted)]";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-title"
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: "var(--env-card-bg)", color: "var(--env-text)" }}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl p-5 shadow-xl sm:max-w-lg sm:rounded-3xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="booking-title" className="text-base font-semibold">
              Booking page
            </h2>
            <p className="mt-0.5 text-xs text-[var(--env-muted)]">
              Share one link and let people pick a free time. They only see which times are free, never your events.
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[var(--env-row-hover)] cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!loaded ? (
          <p className="py-8 text-center text-xs text-[var(--env-muted)]">Loading...</p>
        ) : reason ? (
          <p className="py-6 text-sm text-[var(--env-muted)]">{reason}</p>
        ) : (
          <form onSubmit={save} className="mt-4 space-y-4">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--env-card-border)] px-3.5 py-3 text-sm font-medium">
              People can book times
              <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="h-4 w-4 accent-[var(--env-accent)]" />
            </label>

            <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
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
                <select id="bk-duration" value={form.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })} className={`${fieldCls} w-full`}>
                  {durations.map((d) => (
                    <option key={d} value={d}>
                      {d} minutes
                    </option>
                  ))}
                </select>
              </div>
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

            <div className="grid grid-cols-2 gap-3">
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

            {link && (
              <div className="flex items-center gap-2 rounded-2xl bg-[var(--env-row-hover)] px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{link}</span>
                <button type="button" onClick={() => void copy()} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-[var(--env-card-bg)] cursor-pointer">
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy link"}
                </button>
              </div>
            )}

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex items-center justify-end gap-3">
              {saved && <span className="text-xs text-[var(--env-muted)]">Saved</span>}
              <button type="submit" disabled={busy} className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold sl-btn-primary disabled:opacity-50">
                {busy ? "Saving" : form.slug ? "Save" : "Create booking page"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
