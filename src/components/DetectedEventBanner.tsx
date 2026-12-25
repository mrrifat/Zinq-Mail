"use client";

import { useTranslations } from "next-intl";
import { showDayTime } from "@/lib/date-display";
import React, { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarPlus, Check, X } from "lucide-react";
import { detectEventFromEmail } from "@/lib/mail/event-detector";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface DetectedEventBannerProps {
  messageId: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  messageDate: string;
}

export function DetectedEventBanner({
  messageId,
  subject,
  textBody,
  htmlBody,
  messageDate,
}: DetectedEventBannerProps) {
  const t = useTranslations("webmail");
  const [dismissedFor, setDismissedFor] = useState<string>("");
  const [addedFor, setAddedFor] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const detected = useMemo(
    () => detectEventFromEmail(subject, textBody, htmlBody, messageDate),
    [subject, textBody, htmlBody, messageDate]
  );

  if (!detected || dismissedFor === messageId) return null;

  const isAdded = addedFor === messageId;

  async function handleAdd() {
    if (!detected || saving) return;
    setSaving(true);
    try {
      const res = await sendRequest("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: detected.summary.slice(0, 200),
          startAt: detected.startAt.toISOString(),
          endAt: detected.endAt.toISOString(),
          allDay: false,
        }),
      });
      if (await requestFailed(res, t("eventNotAdded"))) return;
      setAddedFor(messageId);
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
      className="@3xl:ml-[52px] mb-3 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="h-7 w-7 rounded-lg bg-[var(--env-accent-soft)] text-[var(--env-accent-ink)] flex items-center justify-center shrink-0">
          <CalendarPlus className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <div className="font-semibold truncate">{t("eventDetectedSummary", { summary: detected.summary })}</div>
          <div className="text-[12px] text-[var(--env-muted)]">
            {showDayTime(detected.startAt)}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {isAdded ? (
          <Link
            href="/calendar"
            className="h-7 px-2.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-1"
          >
            <Check className="h-3.5 w-3.5" />{t("addedView")}</Link>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleAdd()}
            className="h-7 px-3 rounded-lg btn-zinq-primary font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            {saving ? t("adding") : t("addToCalendar")}
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissedFor(messageId)}
          className="p-1 rounded-md text-[var(--env-muted)] hover:text-current cursor-pointer"
          aria-label={t("dismissDetectedEvent")}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
