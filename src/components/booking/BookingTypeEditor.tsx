"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2, X } from "lucide-react";
import { ZinqSelect } from "@/components/ZinqSelect";

type BookingT = ReturnType<typeof useTranslations<"booking">>;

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
  { hours: 48, labelKey: "reminder2Days" },
  { hours: 24, labelKey: "reminder1Day" },
  { hours: 1, labelKey: "reminder1Hour" },
] as const;

const LOCATIONS: Array<{ id: BookingTypeView["locationKind"]; labelKey: Parameters<BookingT>[0]; hintKey?: Parameters<BookingT>[0] }> = [
  { id: "", labelKey: "locNone" },
  { id: "meet", labelKey: "locMeet", hintKey: "locMeetHint" },
  { id: "zoom", labelKey: "locZoom", hintKey: "locZoomHint" },
  { id: "video", labelKey: "locVideo", hintKey: "locVideoHint" },
  { id: "phone", labelKey: "locPhone", hintKey: "locPhoneHint" },
  { id: "place", labelKey: "locPlace", hintKey: "locPlaceHint" },
  { id: "custom", labelKey: "locCustom", hintKey: "locCustomHint" },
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
  const t = useTranslations("booking");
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
    if (!res?.ok) return setError(data?.error || t("couldNotSave"));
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
        <h3 className="text-sm font-semibold">{type ? t("editType") : t("newType")}</h3>
        <button type="button" aria-label={t("close")} onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--env-row-hover)] cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
        <div>
          <label htmlFor="bt-title" className={labelCls}>
            {t("typeName")}
          </label>
          <input id="bt-title" required maxLength={80} value={form.title} placeholder={t("typeNamePlaceholder")} onChange={(e) => set({ title: e.target.value })} className={`${fieldCls} w-full`} />
        </div>
        <div>
          <label htmlFor="bt-duration" className={labelCls}>
            {t("length")}
          </label>
          <ZinqSelect
            id="bt-duration"
            size="field"
            value={String(form.durationMin)}
            onChange={(v) => set({ durationMin: Number(v) })}
            options={durations.map((d) => ({ value: String(d), label: t("minutes", { count: d }) }))}
          />
        </div>
      </div>

      <div>
        <label htmlFor="bt-slug" className={labelCls}>
          {t("typeLink")}
        </label>
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 font-mono text-xs text-[var(--env-muted)]">/book/{pageSlug || "..."}/</span>
          <input
            id="bt-slug"
            value={form.slug}
            maxLength={40}
            placeholder={t("typeLinkPlaceholder")}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
            className={`${fieldCls} min-w-0 flex-1 font-mono`}
          />
        </div>
      </div>

      <div>
        <label htmlFor="bt-intro" className={labelCls}>
          {t("descriptionOptional")}
        </label>
        <textarea
          id="bt-intro"
          rows={2}
          maxLength={300}
          value={form.intro}
          placeholder={t("introPlaceholder")}
          onChange={(e) => set({ intro: e.target.value })}
          className={`${fieldCls} h-auto w-full py-2`}
        />
      </div>

      <div className={`grid gap-3 ${form.locationKind === "video" || form.locationKind === "place" || form.locationKind === "custom" ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""}`}>
        <div>
          <label htmlFor="bt-where" className={labelCls}>
            {t("whereYouMeet")}
          </label>
          <ZinqSelect
            id="bt-where"
            size="field"
            value={form.locationKind}
            onChange={(v) => set({ locationKind: v as BookingTypeView["locationKind"] })}
            options={places.map((l) => ({ value: l.id, label: t(l.labelKey) }))}
          />
        </div>
        {(form.locationKind === "video" || form.locationKind === "place" || form.locationKind === "custom") && (
          <div>
            <label htmlFor="bt-where-value" className={labelCls}>
              {form.locationKind === "video" ? t("videoLinkLabel") : form.locationKind === "place" ? t("address") : t("details")}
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
      {loc.hintKey && (
        <p className="-mt-2 text-xs text-[var(--env-muted)]">
          {needsConnect ? t("connectFirstHint", { name: appName }) : t(loc.hintKey)}
        </p>
      )}

      <div>
        <span className={labelCls}>{t("guestQuestions")}</span>
        <div className="space-y-2">
          {form.questions.map((q, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                aria-label={t("questionNumber", { number: i + 1 })}
                value={q.label}
                maxLength={120}
                placeholder={t("questionPlaceholder")}
                onChange={(e) => setQuestion(i, { label: e.target.value })}
                className={`${fieldCls} min-w-0 flex-1`}
              />
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-[var(--env-muted)]">
                <input type="checkbox" checked={q.required} onChange={(e) => setQuestion(i, { required: e.target.checked })} className="h-3.5 w-3.5 accent-[var(--env-accent)]" />
                {t("required")}
              </label>
              <button
                type="button"
                aria-label={t("removeQuestion", { number: i + 1 })}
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
              {t("addQuestion")}
            </button>
          )}
        </div>
      </div>

      <div>
        <span className={labelCls}>{t("remindGuest")}</span>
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
              {t(r.labelKey)}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-[var(--env-muted)]">{t("remindHint")}</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="bt-max" className={labelCls}>
            {t("maxPerDay")}
          </label>
          <input id="bt-max" type="number" min={0} max={20} value={form.maxPerDay} onChange={(e) => set({ maxPerDay: Number(e.target.value) })} className={`${fieldCls} w-full`} />
          <p className="mt-1 text-xs text-[var(--env-muted)]">{t("maxPerDayHint")}</p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 self-start pt-6 text-sm">
          <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="h-4 w-4 accent-[var(--env-accent)]" />
          {t("typeEnabled")}
        </label>
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer">
          {t("cancel")}
        </button>
        <button type="submit" disabled={busy} className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold sl-btn-primary disabled:opacity-50">
          {busy ? t("saving") : t("save")}
        </button>
      </div>
    </form>
  );
}

/** Names the meeting app from its link, so people see "Zoom" rather than a long address. */
export function videoAppName(link: string, fallback = "Your video link"): string {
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
  return host ? fallback : "";
}

/** One short line for the meeting types list: where each meeting happens. */
export function whereSummary(t: Pick<BookingTypeView, "locationKind" | "locationValue">, apps: MeetingAppView[], tr: BookingT): string {
  if (t.locationKind === "meet" || t.locationKind === "zoom") {
    const name = t.locationKind === "zoom" ? "Zoom" : "Google Meet";
    return apps.some((a) => a.app === t.locationKind && a.status === "on") ? tr("whereNewAppLink", { name }) : tr("whereFreeUntilConnect", { name });
  }
  if (t.locationKind === "video") return t.locationValue ? videoAppName(t.locationValue, tr("yourVideoLink")) : tr("whereFreeRoom");
  if (t.locationKind === "phone") return tr("locPhone");
  if (t.locationKind === "place") return tr("locPlace");
  if (t.locationKind === "custom") return tr("locCustom");
  return "";
}
