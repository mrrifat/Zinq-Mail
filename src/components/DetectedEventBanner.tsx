"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarPlus, Check, X } from "lucide-react";

interface DetectedEventBannerProps {
  messageId: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  messageDate: string;
}

interface DetectedEvent {
  summary: string;
  startAt: Date;
  endAt: Date;
}

const MONTHS: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

function parseTimeParts(hourStr: string, minStr?: string, ampm?: string): { h: number; m: number } | null {
  let h = Number(hourStr);
  const m = minStr ? Number(minStr) : 0;
  if (Number.isNaN(h) || Number.isNaN(m) || m < 0 || m > 59) return null;
  if (ampm) {
    const lower = ampm.toLowerCase();
    if (h < 1 || h > 12) return null;
    if (lower === "pm" && h < 12) h += 12;
    if (lower === "am" && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return { h, m };
}

function detectEventFromEmail(
  subject: string,
  plain: string,
  refIso: string
): DetectedEvent | null {
  const ref = new Date(refIso.endsWith("Z") || refIso.includes("+") ? refIso : `${refIso}Z`);
  const base = Number.isNaN(ref.getTime()) ? new Date() : ref;
  const corpus = `${subject}\n${plain}`.slice(0, 3000);
  const summary = subject.replace(/^(re|fwd?):\s*/i, "").trim() || "Calendar Event";

  // 1. ISO date + time: 2026-12-15 at 14:30 or 2026-12-15 2:30 PM
  const isoMatch = corpus.match(
    /\b(20\d{2})-(\d{2})-(\d{2})(?:[\s,]+(?:at\s+)?)(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i
  );
  if (isoMatch) {
    const t = parseTimeParts(isoMatch[4], isoMatch[5], isoMatch[6]);
    if (t) {
      const startAt = new Date(
        Number(isoMatch[1]),
        Number(isoMatch[2]) - 1,
        Number(isoMatch[3]),
        t.h,
        t.m
      );
      if (!Number.isNaN(startAt.getTime())) {
        return { summary, startAt, endAt: new Date(startAt.getTime() + 3600_000) };
      }
    }
  }

  // 2. Month Day(, Year) + time: Dec 15, 2026 at 3:00 PM / January 8 at 10am
  const monthMatch = corpus.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?(?:[\s,]+(?:at|@)?\s*)(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
  );
  if (monthMatch) {
    const month = MONTHS[monthMatch[1].toLowerCase()];
    const day = Number(monthMatch[2]);
    const year = monthMatch[3] ? Number(monthMatch[3]) : base.getFullYear();
    const t = parseTimeParts(monthMatch[4], monthMatch[5], monthMatch[6]);
    if (month !== undefined && day >= 1 && day <= 31 && t) {
      const startAt = new Date(year, month, day, t.h, t.m);
      if (!Number.isNaN(startAt.getTime())) {
        return { summary, startAt, endAt: new Date(startAt.getTime() + 3600_000) };
      }
    }
  }

  // 3. Relative day ("tomorrow" / weekday) + time, gated by meeting/event cue
  const hasCue = /\b(meet(?:ing)?|call|sync|appointment|interview|flight|dinner|lunch|demo|zoom|calendar|schedule)\b/i.test(
    corpus
  );
  if (hasCue) {
    const relMatch = corpus.match(
      /\b(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+(?:at\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
    );
    if (relMatch) {
      const word = relMatch[1].toLowerCase();
      const t = parseTimeParts(relMatch[2], relMatch[3], relMatch[4]);
      if (t) {
        const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), t.h, t.m);
        if (word === "tomorrow") {
          d.setDate(d.getDate() + 1);
        } else if (word !== "today" && WEEKDAYS[word] !== undefined) {
          const diff = (WEEKDAYS[word] - d.getDay() + 7) % 7 || 7;
          d.setDate(d.getDate() + diff);
        }
        return { summary, startAt: d, endAt: new Date(d.getTime() + 3600_000) };
      }
    }
  }

  return null;
}

export function DetectedEventBanner({
  messageId,
  subject,
  textBody,
  htmlBody,
  messageDate,
}: DetectedEventBannerProps) {
  const [dismissedFor, setDismissedFor] = useState<string>("");
  const [addedFor, setAddedFor] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const detected = useMemo(() => {
    const plain =
      textBody?.trim() ||
      htmlBody
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return detectEventFromEmail(subject, plain, messageDate);
  }, [subject, textBody, htmlBody, messageDate]);

  if (!detected || dismissedFor === messageId) return null;

  const isAdded = addedFor === messageId;

  async function handleAdd() {
    if (!detected || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: detected.summary.slice(0, 200),
          startAt: detected.startAt.toISOString(),
          endAt: detected.endAt.toISOString(),
          allDay: false,
        }),
      });
      if (res.ok) setAddedFor(messageId);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        borderColor: "var(--env-card-border)",
        backgroundColor: "var(--env-row-hover)",
      }}
      className="sm:ml-[52px] mb-3 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="h-7 w-7 rounded-lg bg-[var(--env-accent-soft)] text-[var(--env-accent-ink)] flex items-center justify-center shrink-0">
          <CalendarPlus className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <div className="font-semibold truncate">
            Event detected: {detected.summary}
          </div>
          <div className="text-[11px] text-[var(--env-muted)]">
            {detected.startAt.toLocaleString([], {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {isAdded ? (
          <Link
            href="/calendar"
            className="h-7 px-2.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-1"
          >
            <Check className="h-3.5 w-3.5" />
            Added · View
          </Link>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleAdd()}
            className="h-7 px-3 rounded-lg btn-zinq-primary font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            {saving ? "Adding…" : "Add to Calendar"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissedFor(messageId)}
          className="p-1 rounded-md text-[var(--env-muted)] hover:text-current cursor-pointer"
          aria-label="Dismiss detected event"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
