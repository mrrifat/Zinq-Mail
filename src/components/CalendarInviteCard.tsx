"use client";

import { showDayTime, showTime, showWallDay } from "@/lib/date-display";
import React, { useEffect, useState } from "react";
import { Calendar, Check, HelpCircle, MapPin, Repeat, Users, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { repeatText } from "@/components/calendar/repeat-label";
import type { EventGuest } from "@/lib/calendar/recurrence";

interface InviteInfo {
  uid: string;
  method: string;
  summary: string;
  description: string;
  location: string;
  start_at: string;
  end_at: string;
  /** The first day where the event takes place, and that place's time zone. */
  start_day: string;
  timezone: string;
  all_day: boolean;
  /** About one date of a repeating event, not all of it. */
  single_date: boolean;
  rule: string;
  organizerEmail: string;
  organizerName: string;
  guests: EventGuest[];
}

type RsvpStatus = "accepted" | "tentative" | "declined";

/** The attachments worth a card. One invitation often comes twice: as an unnamed part and as a file. */
export function calendarAttachments<A extends { filename: string; content_type: string }>(attachments: A[]): A[] {
  const files = attachments.filter((a) => a.filename.toLowerCase().endsWith(".ics") || a.content_type.toLowerCase() === "application/ics");
  return files.length ? files : attachments.filter((a) => a.content_type.toLowerCase().includes("text/calendar")).slice(0, 1);
}

export function CalendarInviteCard({ attachmentId }: { attachmentId: string }) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [mine, setMine] = useState(false);
  const [eventId, setEventId] = useState<string | null>(null);
  const [myStatus, setMyStatus] = useState<RsvpStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/calendar/rsvp?attachmentId=${encodeURIComponent(attachmentId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.invite) return;
        setInvite(data.invite);
        setMine(Boolean(data.mine));
        setEventId(data.eventId ?? null);
        setMyStatus(data.myStatus ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [attachmentId]);

  if (!invite) return null;

  async function respond(status: RsvpStatus) {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/calendar/rsvp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attachmentId, status, sendReply: true }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice(data?.error || t("saveFailed"));
        return;
      }
      setMyStatus(status);
      if (status === "declined") setNotice(data.replied ? t("declinedAndTold") : t("declined"));
      else setNotice(data.replied ? t("addedAndTold") : t("added"));
    } catch {
      setNotice(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function removeCancelled() {
    if (!eventId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/calendar?id=${encodeURIComponent(eventId)}`, { method: "DELETE" });
      if (res.ok) setEventId(null);
      setNotice(res.ok ? t("removed") : t("saveFailed"));
    } catch {
      setNotice(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  // An all-day date is the same day in every zone.
  const [y, m, d] = invite.start_at.slice(0, 10).split("-").map(Number);
  const startStr = invite.all_day
    ? showWallDay(new Date(y, m - 1, d), { day: "numeric", month: "short", year: "numeric" }, locale)
    : showDayTime(new Date(invite.start_at), undefined, undefined, locale);
  const endStr = showTime(new Date(invite.end_at), undefined, locale);

  const cancelled = invite.method === "CANCEL";
  const answer = invite.method === "REPLY" ? invite.guests[0] : undefined;
  const answerText = { accepted: "replyAccepted", tentative: "replyTentative", declined: "replyDeclined" } as const;
  const status = cancelled
    ? t("cancelled")
    : answer && answer.status !== "waiting"
      ? t(answerText[answer.status], { name: answer.name || answer.email })
      : mine
        ? t("yourEvent")
        : null;
  // Only an invitation asks for an answer. A cancellation or a guest's reply just informs.
  const canAnswer = !cancelled && invite.method !== "REPLY" && !mine;

  return (
    <div
      style={{
        borderColor: "var(--env-card-border)",
        backgroundColor: "var(--env-row-hover)",
      }}
      className="@3xl:ml-[52px] mb-3 rounded-2xl border p-3.5 space-y-2.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-xl bg-[var(--env-accent-soft)] text-[var(--env-accent-ink)] flex items-center justify-center shrink-0">
            <Calendar className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold truncate">{invite.summary}</div>
            <div className="text-[12px] text-[var(--env-muted)]">
              {startStr}
              {!invite.all_day && ` – ${endStr}`}
            </div>
            {invite.rule && (
              <div className="flex items-center gap-1 text-[11.5px] text-[var(--env-muted)] mt-0.5">
                <Repeat className="h-3 w-3 shrink-0" />
                <span className="truncate">{repeatText(t, invite.rule, invite.start_day, invite.timezone, locale)}</span>
              </div>
            )}
            {invite.location && (
              <div className="flex items-center gap-1 text-[11.5px] text-[var(--env-muted)] mt-0.5">
                <MapPin className="h-3 w-3 shrink-0" />
                <span className="truncate">{invite.location}</span>
              </div>
            )}
            {invite.organizerEmail && (
              <div className="text-[11.5px] text-[var(--env-muted)] mt-0.5">
                {t("organizer", { name: invite.organizerName ? `${invite.organizerName} (${invite.organizerEmail})` : invite.organizerEmail })}
              </div>
            )}
            {invite.guests.length > 1 && (
              <div className="flex items-center gap-1 text-[11.5px] text-[var(--env-muted)] mt-0.5" title={invite.guests.map((g) => g.email).join(", ")}>
                <Users className="h-3 w-3 shrink-0" />
                <span>{t("guestCount", { count: invite.guests.length })}</span>
              </div>
            )}
            {status && <div className="text-[12px] font-medium mt-1">{status}</div>}
          </div>
        </div>

        {canAnswer && (
          <div className="flex items-center gap-1.5">
            {(
              [
                { key: "accepted", label: t("accept"), Icon: Check },
                { key: "tentative", label: t("maybe"), Icon: HelpCircle },
                { key: "declined", label: t("decline"), Icon: X },
              ] as const
            ).map(({ key, label, Icon }) => {
              const active = myStatus === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={saving}
                  onClick={() => respond(key)}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--env-accent)",
                          color: "var(--env-on-accent)",
                          borderColor: "var(--env-accent)",
                        }
                      : { borderColor: "var(--env-card-border)" }
                  }
                  className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[12px] font-medium cursor-pointer disabled:opacity-60"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
        )}
        {cancelled && eventId && !mine && !invite.single_date && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void removeCancelled()}
            style={{ borderColor: "var(--env-card-border)" }}
            className="rounded-xl border px-2.5 py-1 text-[12px] font-medium cursor-pointer hover:bg-[var(--env-canvas-bg)] disabled:opacity-60"
          >
            {t("removeFromCalendar")}
          </button>
        )}
      </div>

      {notice && (
        <div className="text-[11.5px] text-[var(--env-muted)]">{notice}</div>
      )}
    </div>
  );
}
