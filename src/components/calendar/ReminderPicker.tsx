"use client";

import { Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ZinqSelect } from "@/components/ZinqSelect";
import { ALL_DAY_REMINDER_CHOICES, REMINDER_CHOICES, reminderLabel } from "./repeat-label";

const MAX_REMINDERS = 5;

export function ReminderPicker({ value, onChange, allDay }: { value: number[]; onChange: (next: number[]) => void; allDay: boolean }) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const choices = allDay ? ALL_DAY_REMINDER_CHOICES : REMINDER_CHOICES;
  const free = choices.find((c) => !value.includes(c));
  const rows = value.length ? value : [null];
  return (
    <div className="space-y-1.5">
      {rows.map((minutes, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <ZinqSelect
            aria-label={t("reminder")}
            size="xs"
            className="flex-1"
            value={minutes === null ? "none" : String(minutes)}
            onChange={(v) => onChange(v === "none" ? value.filter((_, j) => j !== i) : [...new Set(value.length ? value.map((m, j) => (j === i ? Number(v) : m)) : [Number(v)])])}
            options={[
              { value: "none", label: t("reminderNone") },
              // A reminder set on a phone may not be one of our choices.
              ...[...new Set([...choices, ...(minutes === null ? [] : [minutes])])]
                .sort((a, b) => a - b)
                .map((m) => ({ value: String(m), label: reminderLabel(t, m, allDay, locale) })),
            ]}
          />
          {value.length > 1 && (
            <button
              type="button"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              aria-label={t("removeReminder")}
              className="p-1.5 rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
      {value.length > 0 && value.length < MAX_REMINDERS && free !== undefined && (
        <button
          type="button"
          onClick={() => onChange([...value, free])}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--env-muted)] hover:text-current cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          {t("addReminder")}
        </button>
      )}
    </div>
  );
}
