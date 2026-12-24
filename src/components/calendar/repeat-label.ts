import type { useTranslations } from "next-intl";
import { nthOfMonth, ruleToForm, type RepeatForm } from "@/lib/calendar/repeat-form";

type T = ReturnType<typeof useTranslations<"calendar">>;

// 4 January 1970 was a Sunday.
export const weekdayName = (day: number, locale: string, style: "long" | "short" | "narrow" = "long") =>
  new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(new Date(Date.UTC(1970, 0, 4 + day)));

const dateText = (day: string, locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

export function choiceLabel(t: T, choice: RepeatForm["choice"], day: string, locale: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const weekday = weekdayName(d.getUTCDay(), locale);
  switch (choice) {
    case "none":
      return t("repeatNone");
    case "day":
      return t("repeatDay");
    case "week":
      return t("repeatWeek", { weekday });
    case "weekdays":
      return t("repeatWeekdays");
    case "monthDay":
      return t("repeatMonthDay", { day: d.getUTCDate() });
    case "monthNth":
      return t("repeatMonthNth", { nth: String(nthOfMonth(day)), weekday });
    case "year":
      return t("repeatYear", { date: dateText(day, locale, { day: "numeric", month: "long" }) });
    case "custom":
      return t("repeatCustom");
    case "keep":
      return t("repeatKeep");
  }
}

/** "Every week on Tuesday, until 3 March 2027" */
export function repeatText(t: T, rule: string, day: string, tz: string, locale: string): string {
  const form = ruleToForm(rule, day, tz);
  let text = choiceLabel(t, form.choice, day, locale);
  if (form.choice === "custom") {
    text = t(`every${form.unit}`, { count: form.every });
    if (form.unit === "WEEKLY") {
      const days = new Intl.ListFormat(locale).format(form.days.map((d) => weekdayName(d, locale, "short")));
      text = t("everyWithDays", { every: text, days });
    }
  }
  if (form.ends === "on" && form.until) return t("repeatUntil", { repeat: text, date: dateText(form.until, locale, { day: "numeric", month: "long", year: "numeric" }) });
  if (form.ends === "after") return t("repeatTimes", { repeat: text, count: form.count });
  return text;
}

/** "10 minutes before", or a time of day for all-day events. */
export function reminderLabel(t: T, minutes: number, allDay: boolean, locale: string): string {
  if (allDay) {
    const days = Math.ceil(minutes / 1440);
    const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(((days * 1440 - minutes) % 1440) * 60_000));
    return days <= 0 ? t("reminderOnDay", { time }) : t("reminderDaysAt", { days, time });
  }
  if (minutes === 0) return t("reminderAtStart");
  if (minutes < 0) return t("reminderAfter", { count: -minutes });
  if (minutes % 10080 === 0) return t("reminderWeeks", { count: minutes / 10080 });
  if (minutes % 1440 === 0) return t("reminderDays", { count: minutes / 1440 });
  if (minutes % 60 === 0) return t("reminderHours", { count: minutes / 60 });
  return t("reminderMinutes", { count: minutes });
}

export const REMINDER_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080];
/** 9:00 on the day, and 9:00 one day, two days and a week before. */
export const ALL_DAY_REMINDER_CHOICES = [-540, 900, 2340, 9540];
