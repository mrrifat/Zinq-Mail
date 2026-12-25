"use client";

import { fromInputValue, shownTimeZone } from "@/lib/date-display";
import { useState } from "react";
import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { EmailAutocompleteInput } from "@/components/EmailAutocompleteInput";
import { ZinqSelect } from "@/components/ZinqSelect";
import { formToRule, NO_REPEAT, ruleToForm, type RepeatChoice, type RepeatForm, type RepeatUnit } from "@/lib/calendar/repeat-form";
import type { EditScope } from "@/lib/calendar/store";
import { parseRecipients, recipientAddress } from "@/lib/mail/recipients";
import { ReminderPicker } from "./ReminderPicker";
import { choiceLabel, weekdayName } from "./repeat-label";
import { ScopeDialog } from "./ScopeDialog";
import type { EventInstance } from "./types";

const REMINDER_KEY = "zinq_calendar_reminder";
const pad = (n: number) => String(n).padStart(2, "0");
export const dateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeInput = (d: Date) => `${dateInput(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** The reminder picked last time, so people set it once. Ten minutes until then. */
function usualReminder(): number[] {
  const saved = localStorage.getItem(REMINDER_KEY);
  if (saved === null) return [10];
  const minutes = Number(saved);
  return saved !== "" && Number.isInteger(minutes) ? [minutes] : [];
}

const inputClass =
  "w-full px-2.5 py-1.5 rounded-xl border border-[var(--env-card-border)] bg-transparent text-xs focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70";
const labelClass = "block text-[12px] font-medium text-[var(--env-muted)] mb-1";

export interface SaveResult {
  sent: number;
  failed: string[];
}

export function EventForm({
  editing,
  slot,
  onSaved,
  onClose,
}: {
  editing: EventInstance | null;
  /** The time a new event starts and ends. */
  slot: { start: Date; end: Date };
  onSaved: (invites: SaveResult) => void;
  onClose: () => void;
}) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const o = editing?.occurrence;
  const event = editing?.event;

  const [summary, setSummary] = useState(o?.summary || "");
  const [location, setLocation] = useState(o?.location || "");
  const [description, setDescription] = useState(o?.description || "");
  const [allDay, setAllDay] = useState(Boolean(o?.allDay));
  const firstStart = editing?.start || slot.start;
  const firstEnd = editing?.end || slot.end;
  const [startAt, setStartAt] = useState(o?.allDay ? dateInput(firstStart) : timeInput(firstStart));
  const [endAt, setEndAt] = useState(o?.allDay ? dateInput(firstEnd) : timeInput(firstEnd));
  const startDay = startAt.slice(0, 10) || dateInput(firstStart);
  const [firstRepeat] = useState<RepeatForm>(() => (event ? ruleToForm(event.rule, dateInput(firstStart), event.allDay ? "UTC" : event.tz) : NO_REPEAT));
  const [repeat, setRepeat] = useState(firstRepeat);
  const firstGuests = (event?.guests || []).map((g) => g.email);
  const [guests, setGuests] = useState(firstGuests.length ? `${firstGuests.join(", ")}, ` : "");
  const [reminders, setReminders] = useState<number[]>(() => (o ? o.reminders : usualReminder()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [askScope, setAskScope] = useState(false);

  const guestList = parseRecipients(guests);
  const guestEmails = guestList.valid.map((g) => (recipientAddress(g) || g).toLowerCase());
  const guestsChanged = guestEmails.join() !== firstGuests.join();
  const repeatTouched = JSON.stringify(repeat) !== JSON.stringify(firstRepeat);
  const canInvite = !editing?.shared;

  function changeStart(next: string) {
    // The end moves along, so the length stays the same.
    const before = new Date(allDay ? `${startAt}T00:00` : startAt).getTime();
    const after = new Date(allDay ? `${next}T00:00` : next).getTime();
    const end = new Date(allDay ? `${endAt}T00:00` : endAt).getTime();
    setStartAt(next);
    if ([before, after, end].every(Number.isFinite) && end >= before) {
      const moved = new Date(end + after - before);
      setEndAt(allDay ? dateInput(moved) : timeInput(moved));
    }
  }

  function changeAllDay(next: boolean) {
    setAllDay(next);
    const endDay = endAt.slice(0, 10) || startDay;
    setStartAt(next ? startDay : `${startDay}T09:00`);
    setEndAt(next ? endDay : `${endDay}T10:00`);
    // "10 minutes before midnight" helps nobody, so reminders start over.
    setReminders(next ? [] : usualReminder());
  }

  function setLength(minutes: number) {
    const s = new Date(startAt);
    if (!Number.isNaN(s.getTime())) setEndAt(timeInput(new Date(s.getTime() + minutes * 60_000)));
  }

  async function save(scope: EditScope) {
    setSaving(true);
    setError("");
    try {
      const rule = formToRule(repeat, startDay);
      const ruleChanged = rule !== formToRule(firstRepeat, dateInput(firstStart));
      const wholeSeries = scope !== "this";
      const res = await fetch("/api/calendar", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(event ? { id: event.id, scope, occurrence: o?.key || undefined } : {}),
          summary: summary.trim(),
          location: location.trim(),
          description: description.trim(),
          startAt: allDay ? startAt : fromInputValue(startAt).toISOString(),
          endAt: allDay ? endAt : fromInputValue(endAt).toISOString(),
          allDay,
          timezone: shownTimeZone(),
          reminders,
          // Left out when nothing changed, so a rule set on a phone stays exactly as it was.
          ...(wholeSeries && (!editing || ruleChanged) ? { repeat: rule } : {}),
          ...(wholeSeries && canInvite && (!editing || guestsChanged)
            ? { guests: guestEmails.map((email) => ({ email, name: event?.guests.find((g) => g.email === email)?.name || "" })) }
            : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setAskScope(false);
        setError(data?.error || t("saveFailed"));
        return;
      }
      if (!allDay && !editing) localStorage.setItem(REMINDER_KEY, reminders.length ? String(reminders[0]) : "");
      onSaved(data?.invites || { sent: 0, failed: [] });
    } catch {
      setAskScope(false);
      setError(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim() || !startAt || !endAt) return;
    if (new Date(endAt) < new Date(startAt)) return setError(t("endBeforeStart"));
    if (guestList.invalid.length) return setError(t("badGuest", { address: guestList.invalid[0] }));
    if (repeat.choice !== "none" && repeat.choice !== "keep" && repeat.ends === "on" && (!repeat.until || repeat.until < startDay)) {
      return setError(t("badRepeatEnd"));
    }
    if (event?.rule && o?.key) return setAskScope(true);
    void save("all");
  }

  const choices: RepeatChoice[] = ["none", "day", "week", "weekdays", "monthDay", "monthNth", "year", "custom", ...(firstRepeat.choice === "keep" ? (["keep"] as const) : [])];
  const edit = (patch: Partial<RepeatForm>) => setRepeat((r) => ({ ...r, ...patch }));
  const pickChoice = (choice: RepeatChoice) =>
    setRepeat((r) =>
      choice === "keep" ? firstRepeat : { ...r, choice, days: choice === "custom" && !r.days.length ? [new Date(`${startDay}T00:00:00Z`).getUTCDay()] : r.days }
    );
  const hasGuests = guestEmails.length > 0;

  return (
    <div className="zinq-modal fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={editing ? t("editEvent") : t("newEvent")}
        style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl border shadow-[var(--sl-shadow-float)] p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{editing ? t("editEvent") : t("newEvent")}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer" aria-label={t("close")}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          type="text"
          required
          autoFocus
          maxLength={200}
          placeholder={t("eventTitle")}
          aria-label={t("eventTitle")}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          className={`${inputClass} !px-3 !py-2 !text-sm`}
        />

        <div className="flex items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
            <input type="checkbox" checked={allDay} onChange={(e) => changeAllDay(e.target.checked)} className="accent-[var(--env-accent)] rounded" />
            {t("allDayEvent")}
          </label>
          {!allDay && (
            <div className="flex items-center gap-1">
              {[30, 60, 120].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLength(m)}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="px-2 py-0.5 rounded-lg border text-[12px] text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                >
                  {m < 60 ? t("shortMinutes", { count: m }) : t("shortHours", { count: m / 60 })}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <label>
            <span className={labelClass}>{t("starts")}</span>
            <input type={allDay ? "date" : "datetime-local"} required value={startAt} onChange={(e) => changeStart(e.target.value)} className={inputClass} />
          </label>
          <label>
            <span className={labelClass}>{t("ends")}</span>
            <input type={allDay ? "date" : "datetime-local"} required value={endAt} onChange={(e) => setEndAt(e.target.value)} className={inputClass} />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <span className={labelClass}>{t("repeat")}</span>
            <ZinqSelect
              aria-label={t("repeat")}
              size="xs"
              value={repeat.choice}
              onChange={(v) => pickChoice(v as RepeatChoice)}
              options={choices.map((c) => ({ value: c, label: choiceLabel(t, c, startDay, locale) }))}
            />
          </div>
          <div>
            <span className={labelClass}>{t("reminder")}</span>
            <ReminderPicker value={reminders} onChange={setReminders} allDay={allDay} />
          </div>
        </div>

        {repeat.choice === "custom" && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs">
              <span>{t("every")}</span>
              <input
                type="number"
                min={1}
                max={99}
                value={repeat.every}
                onChange={(e) => edit({ every: Math.min(99, Math.max(1, Number(e.target.value) || 1)) })}
                aria-label={t("every")}
                className={`${inputClass} !w-16`}
              />
              <ZinqSelect
                aria-label={t("repeat")}
                size="xs"
                className="flex-1"
                value={repeat.unit}
                onChange={(v) => edit({ unit: v as RepeatUnit })}
                options={(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const).map((u) => ({ value: u, label: t(`unit${u}`, { count: repeat.every }) }))}
              />
            </div>
            {repeat.unit === "WEEKLY" && (
              <div className="flex gap-1" role="group" aria-label={t("onDays")}>
                {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                  const on = repeat.days.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      aria-label={weekdayName(d, locale)}
                      onClick={() => edit({ days: on ? repeat.days.filter((x) => x !== d) : [...repeat.days, d].sort() })}
                      style={{ borderColor: "var(--env-card-border)", ...(on ? { backgroundColor: "var(--env-nav-active)", color: "var(--env-accent-ink)" } : {}) }}
                      className={`h-8 w-8 rounded-full border text-[12px] cursor-pointer ${on ? "font-semibold" : "text-[var(--env-muted)] hover:bg-[var(--env-row-hover)]"}`}
                    >
                      {weekdayName(d, locale, "narrow")}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {repeat.choice !== "none" && repeat.choice !== "keep" && (
          <div>
            <span className={labelClass}>{t("repeatEnds")}</span>
            <div className="flex items-center gap-2">
              <ZinqSelect
                aria-label={t("repeatEnds")}
                size="xs"
                className="flex-1"
                value={repeat.ends}
                onChange={(v) => edit({ ends: v as RepeatForm["ends"] })}
                options={[
                  { value: "never", label: t("endsNever") },
                  { value: "on", label: t("endsOn") },
                  { value: "after", label: t("endsAfter") },
                ]}
              />
              {repeat.ends === "on" && (
                <input type="date" min={startDay} value={repeat.until} onChange={(e) => edit({ until: e.target.value })} aria-label={t("endsOn")} className={`${inputClass} flex-1`} />
              )}
              {repeat.ends === "after" && (
                <span className="flex flex-1 items-center gap-1.5 text-xs">
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={repeat.count}
                    onChange={(e) => edit({ count: Math.min(999, Math.max(1, Number(e.target.value) || 1)) })}
                    aria-label={t("endsAfter")}
                    className={`${inputClass} !w-20`}
                  />
                  {t("times", { count: repeat.count })}
                </span>
              )}
            </div>
          </div>
        )}

        {canInvite && (
          <div>
            <span className={labelClass}>{t("guests")}</span>
            <div className="px-2 py-1 rounded-xl border border-[var(--env-card-border)] focus-within:ring-2 focus-within:ring-[var(--env-accent)]/70">
              <EmailAutocompleteInput
                value={guests}
                onChange={setGuests}
                ariaLabel={t("guests")}
                placeholder={t("guestsPlaceholder")}
                className="py-0.5 bg-transparent text-xs focus:outline-none"
              />
            </div>
          </div>
        )}

        <input type="text" maxLength={300} placeholder={t("locationPlaceholder")} aria-label={t("locationPlaceholder")} value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass} />
        <textarea
          rows={3}
          maxLength={4000}
          placeholder={t("notesPlaceholder")}
          aria-label={t("notesPlaceholder")}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={`${inputClass} resize-none`}
        />

        {error && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        {/* Focus stays in the guest field while a button is pressed: leaving it turns the address into a chip, which would move the button away from under the finger. */}
        <div className="flex items-center justify-end gap-2 pt-1" onMouseDown={(e) => e.preventDefault()}>
          <button type="button" onClick={onClose} style={{ borderColor: "var(--env-card-border)" }} className="h-9 px-3.5 rounded-full border text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer">
            {t("cancel")}
          </button>
          <button type="submit" disabled={saving} className="h-9 px-4 rounded-full sl-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50">
            {saving ? t("saving") : editing ? (hasGuests ? t("saveAndTell") : t("saveChanges")) : hasGuests ? t("createAndInvite") : t("createEvent")}
          </button>
        </div>
      </form>
      {askScope && (
        <div onClick={(e) => e.stopPropagation()}>
          <ScopeDialog
            title={t("changeWhich")}
            // A new repeat or guest list can't belong to a single date.
            scopes={repeatTouched || guestsChanged ? ["following", "all"] : ["this", "following", "all"]}
            confirmLabel=""
            busy={saving}
            onPick={(s) => void save(s)}
            onClose={() => setAskScope(false)}
          />
        </div>
      )}
    </div>
  );
}
