"use client";

import { showWallDay, showWallDayTime, type DayOptions } from "@/lib/date-display";
import { useState } from "react";
import { Bell, Check, Clock, Download, HelpCircle, MapPin, Pencil, Repeat, Trash2, Users, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { EditScope } from "@/lib/calendar/store";
import type { SaveResult } from "./EventForm";
import { ReminderPicker } from "./ReminderPicker";
import { reminderLabel, repeatText } from "./repeat-label";
import { ScopeDialog } from "./ScopeDialog";
import type { EventInstance } from "./types";

type Answer = "accepted" | "tentative" | "declined";

/** "Thu, 24 Dec 2026, 10:00 – 10:30", in the person's language. */
export function whenText(i: EventInstance, locale: string, allDayText: string): string {
  const day: DayOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric" };
  const time: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  const sameDay = i.start.toDateString() === i.end.toDateString();
  if (i.occurrence.allDay) return `${showWallDay(i.start, day, locale)}${sameDay ? "" : ` – ${showWallDay(i.end, day, locale)}`} · ${allDayText}`;
  return `${showWallDayTime(i.start, day, time, locale)} – ${sameDay ? i.end.toLocaleTimeString(locale, time) : showWallDayTime(i.end, day, time, locale)}`;
}

export function EventDetails({
  instance,
  onEdit,
  onClose,
  onChanged,
}: {
  instance: EventInstance;
  onEdit: () => void;
  onClose: () => void;
  onChanged: (result: SaveResult | null) => void;
}) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const { event, occurrence: o, shared } = instance;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [askDelete, setAskDelete] = useState(false);
  const [reminders, setReminders] = useState(o.reminders);
  const [answer, setAnswer] = useState(o.guests.find((g) => g.email === event.invitedAs)?.status || "waiting");
  const hasGuests = event.guests.length > 0;
  // Someone else's meeting: they change it, this person answers it and picks their own reminder.
  const invited = !shared && !event.mine;
  const canWrite = shared ? event.permission === "write" && !event.organizer : true;
  const day = `${instance.start.getFullYear()}-${String(instance.start.getMonth() + 1).padStart(2, "0")}-${String(instance.start.getDate()).padStart(2, "0")}`;

  async function run(work: () => Promise<Response>, done: (data: { invites?: SaveResult } | null) => void) {
    setBusy(true);
    setError("");
    try {
      const res = await work();
      const data = await res.json().catch(() => null);
      if (!res.ok) setError(data?.error || t("saveFailed"));
      else done(data);
    } catch {
      setError(t("saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  const post = (url: string, method: string, body: unknown) => fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const remove = (scope: EditScope) =>
    run(
      () => fetch(`/api/calendar?${new URLSearchParams({ id: event.id, scope, ...(o.key ? { occurrence: o.key } : {}) })}`, { method: "DELETE" }),
      (data) => onChanged(data?.invites || null)
    );

  const respond = (status: Answer) =>
    run(
      () => post("/api/calendar/rsvp", "POST", { eventId: event.id, status }),
      () => {
        setAnswer(status);
        if (status === "declined") onChanged(null);
      }
    );

  const changeReminders = (next: number[]) => {
    setReminders(next);
    void run(() => post("/api/calendar", "PATCH", { id: event.id, remindersOnly: true, reminders: next }), () => undefined);
  };

  const guestStatus = { accepted: t("guestYes"), tentative: t("guestMaybe"), declined: t("guestNo"), waiting: t("guestWaiting") };

  return (
    <div className="zinq-modal fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={o.summary}
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl border shadow-[var(--sl-shadow-float)] p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-snug break-words">{o.summary}</h2>
            {event.owner_email && (
              <span className="mt-1 inline-block text-[12px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium">
                {t("sharedBy", { name: event.owner_name || event.owner_email })}
              </span>
            )}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer" aria-label={t("close")}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2 text-xs text-[var(--env-muted)]">
          <div className="flex items-start gap-2">
            <Clock className="w-4 h-4 shrink-0" />
            <span>{whenText(instance, locale, t("allDay"))}</span>
          </div>
          {event.rule && (
            <div className="flex items-start gap-2">
              <Repeat className="w-4 h-4 shrink-0" />
              <span>{repeatText(t, event.rule, day, event.allDay ? "UTC" : event.tz, locale)}</span>
            </div>
          )}
          {o.location && (
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 shrink-0" />
              {/^https:\/\/\S+$/.test(o.location) ? (
                <a href={o.location} target="_blank" rel="noopener noreferrer" className="underline break-all">
                  {o.location}
                </a>
              ) : (
                <span className="break-words min-w-0">{o.location}</span>
              )}
            </div>
          )}
          {!shared && !invited && o.reminders.length > 0 && (
            <div className="flex items-start gap-2">
              <Bell className="w-4 h-4 shrink-0" />
              <span>{o.reminders.map((m) => reminderLabel(t, m, o.allDay, locale)).join(" · ")}</span>
            </div>
          )}
          {(hasGuests || invited) && (
            <div className="flex items-start gap-2">
              <Users className="w-4 h-4 shrink-0" />
              <ul className="min-w-0 flex-1 space-y-1">
                {event.organizer && <li className="truncate">{t("organizer", { name: event.organizer.name || event.organizer.email })}</li>}
                {o.guests.map((g) => (
                  <li key={g.email} className="flex items-center justify-between gap-2">
                    <span className="truncate text-[var(--env-text)]" title={g.email}>
                      {g.name || g.email}
                    </span>
                    <span className="shrink-0">{guestStatus[g.status]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {o.description && <p className="pt-2 border-t border-[var(--env-card-border)] text-[var(--env-text)] whitespace-pre-wrap break-words leading-relaxed">{o.description}</p>}
        </div>

        {invited && (
          <div className="space-y-3 pt-3 border-t border-[var(--env-card-border)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium">{t("areYouComing")}</span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ["accepted", t("yes"), Check],
                    ["tentative", t("maybe"), HelpCircle],
                    ["declined", t("no"), X],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    aria-pressed={answer === key}
                    onClick={() => void respond(key)}
                    style={{ borderColor: "var(--env-card-border)", ...(answer === key ? { backgroundColor: "var(--env-nav-active)", color: "var(--env-accent-ink)" } : {}) }}
                    className="h-8 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-60"
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="block text-[12px] font-medium text-[var(--env-muted)] mb-1">{t("reminder")}</span>
              <ReminderPicker value={reminders} onChange={changeReminders} allDay={o.allDay} />
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="pt-2 border-t border-[var(--env-card-border)] flex items-center justify-between gap-2">
          <a
            href={`/api/calendar/export?id=${encodeURIComponent(event.id)}`}
            download
            style={{ borderColor: "var(--env-card-border)" }}
            className="h-8 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {t("exportIcs")}
          </a>
          {canWrite && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => (event.rule || (event.mine && hasGuests) ? setAskDelete(true) : void remove("all"))}
                className="h-8 px-3 rounded-full text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t("delete")}
              </button>
              {!invited && (
                <button type="button" onClick={onEdit} className="h-8 px-3.5 rounded-full sl-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Pencil className="w-3.5 h-3.5" />
                  {t("edit")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {askDelete && (
        <div onClick={(e) => e.stopPropagation()}>
          <ScopeDialog
            title={event.rule ? t("deleteWhich") : t("deleteEvent")}
            note={event.mine && hasGuests ? t("deleteTellsGuests") : undefined}
            scopes={event.rule ? ["this", "following", "all"] : []}
            confirmLabel={t("deleteAndTell")}
            danger
            busy={busy}
            onPick={(s) => void remove(s)}
            onClose={() => setAskDelete(false)}
          />
        </div>
      )}
    </div>
  );
}
