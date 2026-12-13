"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Check, HelpCircle, MapPin, X } from "lucide-react";

interface InviteInfo {
  uid: string;
  method: string;
  summary: string;
  description: string;
  location: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  organizerEmail: string;
  organizerName: string;
}

type RsvpStatus = "accepted" | "tentative" | "declined";

export function CalendarInviteCard({ attachmentId }: { attachmentId: string }) {
  const [invite, setInvite] = useState<InviteInfo | null>(null);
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
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error || "Could not update RSVP");
        return;
      }
      setMyStatus(status);
      setNotice(
        status === "declined"
          ? data.replied
            ? "Declined and notified organizer."
            : "Declined."
          : data.replied
          ? "Added to your calendar and notified organizer."
          : "Added to your calendar."
      );
    } finally {
      setSaving(false);
    }
  }

  const startStr = new Date(invite.start_at).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: invite.all_day ? undefined : "short",
  });
  const endStr = new Date(invite.end_at).toLocaleTimeString([], {
    timeStyle: "short",
  });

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
            {invite.location && (
              <div className="flex items-center gap-1 text-[11.5px] text-[var(--env-muted)] mt-0.5">
                <MapPin className="h-3 w-3 shrink-0" />
                <span className="truncate">{invite.location}</span>
              </div>
            )}
            {invite.organizerEmail && (
              <div className="text-[11.5px] text-[var(--env-muted)] mt-0.5">
                Organizer: {invite.organizerName ? `${invite.organizerName} (${invite.organizerEmail})` : invite.organizerEmail}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              { key: "accepted", label: "Accept", Icon: Check },
              { key: "tentative", label: "Maybe", Icon: HelpCircle },
              { key: "declined", label: "Decline", Icon: X },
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
      </div>

      {notice && (
        <div className="text-[11.5px] text-[var(--env-muted)]">{notice}</div>
      )}
    </div>
  );
}
