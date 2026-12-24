"use client";

import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";

/** Google Meet or Zoom, as connected (or not) by this person. */
export interface MeetingAppView {
  app: "meet" | "zoom";
  name: string;
  connectPath: string;
  status: "off" | "on" | "broken";
  offered: boolean;
}

export interface BookingTypeView {
  id: string;
  slug: string;
  title: string;
  durationMin: number;
  intro: string;
  locationKind: "" | "meet" | "zoom" | "video" | "phone" | "place" | "custom";
  locationValue: string;
  questions: Array<{ label: string; required: boolean }>;
  maxPerDay: number;
  enabled: boolean;
  reminders: number[];
}

const REMINDERS = [
  { hours: 48, label: "2 days before" },
  { hours: 24, label: "1 day before" },
  { hours: 1, label: "1 hour before" },
];

const LOCATIONS: Array<{ id: BookingTypeView["locationKind"]; label: string; hint: string }> = [
  { id: "", label: "Not set", hint: "" },
  { id: "meet", label: "Google Meet, new link each time", hint: "Every booking gets its own Google Meet link, made in your Google account." },
  { id: "zoom", label: "Zoom, new link each time", hint: "Every booking gets its own Zoom meeting, made in your Zoom account." },
  { id: "video", label: "Video call (Zoom, Google Meet, Teams)", hint: "Paste your Zoom, Google Meet or Teams link and every guest gets it. Leave it empty and each booking gets its own free video room." },
  { id: "phone", label: "Phone call", hint: "The guest gives their number and you call them." },
  { id: "place", label: "In person", hint: "The address where you meet." },
  { id: "custom", label: "Other", hint: "Any instructions, like \"I'll send a link the day before\"." },
];

/** Adds or changes one meeting type: its name, link, length, place, questions and daily limit. */
export function BookingTypeEditor({
  type,
  durations,
  maxQuestions,
  pageSlug,
  apps,
  onClose,
  onSaved,
}: {
  type: BookingTypeView | null;
  durations: number[];
  maxQuestions: number;
  pageSlug: string;
  apps: MeetingAppView[];
  onClose: () => void;
  onSaved: (types: BookingTypeView[]) => void;
}) {
  const [form, setForm] = useState<Omit<BookingTypeView, "id" | "enabled"> & { enabled: boolean }>(
    type
      ? { ...type, questions: type.questions.map((q) => ({ ...q })) }
      : { slug: "", title: "", durationMin: 30, intro: "", locationKind: "video", locationValue: "", questions: [], maxPerDay: 0, enabled: true, reminders: [24] }
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const setQuestion = (i: number, patch: Partial<{ label: string; required: boolean }>) =>
    set({ questions: form.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const url = type ? `/api/calendar/booking/types?id=${encodeURIComponent(type.id)}` : "/api/calendar/booking/types";
    const res = await fetch(url, {
      method: type ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, slug: form.slug.trim().toLowerCase(), questions: form.questions.filter((q) => q.label.trim()) }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) return setError(data?.error || "Could not save.");
    onSaved(data.types);
  }

  const fieldCls =
    "h-9 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-[13px] text-[var(--env-text)] zinq-input-focus";
  const labelCls = "mb-1 block text-xs font-medium text-[var(--env-muted)]";
  const loc = LOCATIONS.find((l) => l.id === form.locationKind) || LOCATIONS[0];
  // Google Meet and Zoom show only where they can be connected, or are already in use here.
  const places = LOCATIONS.filter((l) => (l.id !== "meet" && l.id !== "zoom") || l.id === type?.locationKind || apps.some((a) => a.app === l.id));
  const app = apps.find((a) => a.app === form.locationKind);
  const needsConnect = (form.locationKind === "meet" || form.locationKind === "zoom") && app?.status !== "on";
  const appName = form.locationKind === "zoom" ? "Zoom" : "Google Meet";

  return (
    <form onSubmit={save} className="space-y-4 rounded-2xl border border-[var(--env-card-border)] p-3.5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{type ? "Change meeting type" : "New meeting type"}</h3>
        <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--env-row-hover)] cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
        <div>
          <label htmlFor="bt-title" className={labelCls}>
            Name
          </label>
          <input id="bt-title" required maxLength={80} value={form.title} placeholder="Intro call" onChange={(e) => set({ title: e.target.value })} className={`${fieldCls} w-full`} />
        </div>
        <div>
          <label htmlFor="bt-duration" className={labelCls}>
            Length
          </label>
          <select id="bt-duration" value={form.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })} className={`${fieldCls} w-full`}>
            {durations.map((d) => (
              <option key={d} value={d}>
                {d} minutes
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="bt-slug" className={labelCls}>
          Link
        </label>
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 font-mono text-xs text-[var(--env-muted)]">/book/{pageSlug || "..."}/</span>
          <input
            id="bt-slug"
            value={form.slug}
            maxLength={40}
            placeholder="made from the name"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
            className={`${fieldCls} min-w-0 flex-1 font-mono`}
          />
        </div>
      </div>

      <div>
        <label htmlFor="bt-intro" className={labelCls}>
          Description (optional)
        </label>
        <textarea
          id="bt-intro"
          rows={2}
          maxLength={300}
          value={form.intro}
          placeholder="What the meeting is for, or what to prepare."
          onChange={(e) => set({ intro: e.target.value })}
          className={`${fieldCls} h-auto w-full py-2`}
        />
      </div>

      <div className={`grid gap-3 ${form.locationKind === "video" || form.locationKind === "place" || form.locationKind === "custom" ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""}`}>
        <div>
          <label htmlFor="bt-where" className={labelCls}>
            Where you meet
          </label>
          <select id="bt-where" value={form.locationKind} onChange={(e) => set({ locationKind: e.target.value as BookingTypeView["locationKind"] })} className={`${fieldCls} w-full`}>
            {places.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        {(form.locationKind === "video" || form.locationKind === "place" || form.locationKind === "custom") && (
          <div>
            <label htmlFor="bt-where-value" className={labelCls}>
              {form.locationKind === "video" ? "Your Zoom, Google Meet or Teams link (optional)" : form.locationKind === "place" ? "Address" : "Details"}
            </label>
            <input
              id="bt-where-value"
              value={form.locationValue}
              maxLength={300}
              required={form.locationKind !== "video"}
              placeholder={form.locationKind === "video" ? "https://zoom.us/j/… or https://meet.google.com/…" : ""}
              onChange={(e) => set({ locationValue: e.target.value })}
              className={`${fieldCls} w-full`}
            />
          </div>
        )}
      </div>
      {loc.hint && (
        <p className="-mt-2 text-xs text-[var(--env-muted)]">
          {needsConnect ? `Connect ${appName} under Video meetings first. Until then, bookings get a free video room.` : loc.hint}
        </p>
      )}

      <div>
        <span className={labelCls}>Questions for the guest (optional)</span>
        <div className="space-y-2">
          {form.questions.map((q, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                aria-label={`Question ${i + 1}`}
                value={q.label}
                maxLength={120}
                placeholder="What would you like to talk about?"
                onChange={(e) => setQuestion(i, { label: e.target.value })}
                className={`${fieldCls} min-w-0 flex-1`}
              />
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-[var(--env-muted)]">
                <input type="checkbox" checked={q.required} onChange={(e) => setQuestion(i, { required: e.target.checked })} className="h-3.5 w-3.5 accent-[var(--env-accent)]" />
                Required
              </label>
              <button
                type="button"
                aria-label={`Remove question ${i + 1}`}
                onClick={() => set({ questions: form.questions.filter((_, j) => j !== i) })}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {form.questions.length < maxQuestions && (
            <button
              type="button"
              onClick={() => set({ questions: [...form.questions, { label: "", required: false }] })}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add a question
            </button>
          )}
        </div>
      </div>

      <div>
        <span className={labelCls}>Remind the guest by email</span>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {REMINDERS.map((r) => (
            <label key={r.hours} className="flex cursor-pointer items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={form.reminders.includes(r.hours)}
                onChange={(e) =>
                  set({ reminders: e.target.checked ? [...form.reminders, r.hours] : form.reminders.filter((h) => h !== r.hours) })
                }
                className="h-4 w-4 accent-[var(--env-accent)]"
              />
              {r.label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-[var(--env-muted)]">The reminder has a link to move or cancel, so fewer people just don&apos;t show up.</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="bt-max" className={labelCls}>
            Most bookings a day
          </label>
          <input id="bt-max" type="number" min={0} max={20} value={form.maxPerDay} onChange={(e) => set({ maxPerDay: Number(e.target.value) })} className={`${fieldCls} w-full`} />
          <p className="mt-1 text-xs text-[var(--env-muted)]">0 means no limit.</p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 self-start pt-6 text-sm">
          <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="h-4 w-4 accent-[var(--env-accent)]" />
          People can book this
        </label>
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer">
          Cancel
        </button>
        <button type="submit" disabled={busy} className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold sl-btn-primary disabled:opacity-50">
          {busy ? "Saving" : "Save"}
        </button>
      </div>
    </form>
  );
}

/** Names the meeting app from its link, so people see "Zoom" rather than a long address. */
export function videoAppName(link: string): string {
  const host = (() => {
    try {
      return new URL(link).hostname.toLowerCase();
    } catch {
      return "";
    }
  })();
  if (/(^|\.)zoom\.(us|com)$/.test(host)) return "Zoom";
  if (host === "meet.google.com") return "Google Meet";
  if (/(^|\.)teams\.(microsoft|live)\.com$/.test(host)) return "Microsoft Teams";
  if (/(^|\.)webex\.com$/.test(host)) return "Webex";
  if (host === "whereby.com" || host.endsWith(".whereby.com")) return "Whereby";
  return host ? "Your video link" : "";
}

/** One short line for the meeting types list: where each meeting happens. */
export function whereSummary(t: Pick<BookingTypeView, "locationKind" | "locationValue">, apps: MeetingAppView[]): string {
  if (t.locationKind === "meet" || t.locationKind === "zoom") {
    const name = t.locationKind === "zoom" ? "Zoom" : "Google Meet";
    return apps.some((a) => a.app === t.locationKind && a.status === "on") ? `New ${name} link for each booking` : `Free video room until you connect ${name}`;
  }
  if (t.locationKind === "video") return t.locationValue ? videoAppName(t.locationValue) : "Free video room for each booking";
  if (t.locationKind === "phone") return "Phone call";
  if (t.locationKind === "place") return "In person";
  if (t.locationKind === "custom") return "Other";
  return "";
}
