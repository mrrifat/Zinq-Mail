/** The repeat choices in the event form, and the rule each one stands for. */
import { formatRule, ICS_DAYS, parseRule, untilWall, type RepeatRule } from "./recurrence";

export type RepeatUnit = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export type RepeatChoice = "none" | "day" | "week" | "weekdays" | "monthDay" | "monthNth" | "year" | "custom" | "keep";

export interface RepeatForm {
  choice: RepeatChoice;
  every: number;
  unit: RepeatUnit;
  /** Weekdays for a custom weekly repeat, 0 = Sunday. */
  days: number[];
  ends: "never" | "on" | "after";
  /** YYYY-MM-DD */
  until: string;
  count: number;
  /** A rule from another app that the form can't show, kept as it is. */
  original: string;
}

export const NO_REPEAT: RepeatForm = { choice: "none", every: 1, unit: "WEEKLY", days: [], ends: "never", until: "", count: 10, original: "" };

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);

/** Which weekday of the month a date is: 1 to 4, or -1 for the last one. */
export function nthOfMonth(day: string): number {
  const d = dateOf(day);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return d.getUTCDate() + 7 > last ? -1 : Math.ceil(d.getUTCDate() / 7);
}

function baseRule(form: RepeatForm, day: string): string {
  const d = dateOf(day);
  const weekday = ICS_DAYS[d.getUTCDay()];
  switch (form.choice) {
    case "none":
      return "";
    case "keep":
      return form.original;
    case "day":
      return "FREQ=DAILY";
    case "week":
      return `FREQ=WEEKLY;BYDAY=${weekday}`;
    case "weekdays":
      return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
    case "monthDay":
      return `FREQ=MONTHLY;BYMONTHDAY=${d.getUTCDate()}`;
    case "monthNth":
      return `FREQ=MONTHLY;BYDAY=${nthOfMonth(day)}${weekday}`;
    case "year":
      return "FREQ=YEARLY";
    case "custom": {
      const days = form.unit === "WEEKLY" ? (form.days.length ? form.days : [d.getUTCDay()]) : [];
      return [
        `FREQ=${form.unit}`,
        `INTERVAL=${Math.max(1, form.every)}`,
        form.unit === "MONTHLY" ? `BYMONTHDAY=${d.getUTCDate()}` : "",
        days.length ? `BYDAY=${[...days].sort((a, b) => a - b).map((x) => ICS_DAYS[x]).join(",")}` : "",
      ]
        .filter(Boolean)
        .join(";");
    }
  }
}

/** The rule for a form, for an event whose (first) day is given as YYYY-MM-DD. */
export function formToRule(form: RepeatForm, day: string): string {
  const rule = parseRule(baseRule(form, day));
  if (!rule) return form.choice === "keep" ? form.original : "";
  if (form.choice !== "keep") {
    rule.count = form.ends === "after" ? Math.min(999, Math.max(1, form.count)) : null;
    rule.until = form.ends === "on" && form.until ? form.until.replace(/-/g, "") : "";
  }
  return formatRule(rule);
}

/** Fills the form from a stored rule. */
export function ruleToForm(text: string, day: string, tz: string): RepeatForm {
  if (!text) return NO_REPEAT;
  const rule = parseRule(text);
  if (!rule) return { ...NO_REPEAT, choice: "keep", original: text };
  const until = untilWall(rule.until, tz);
  const d = dateOf(day);
  const form: RepeatForm = {
    choice: "keep",
    every: rule.interval,
    unit: rule.freq,
    days: rule.byDay.map((b) => b.day),
    ends: rule.count ? "after" : rule.until ? "on" : "never",
    until: Number.isFinite(until) ? new Date(until).toISOString().slice(0, 10) : "",
    count: rule.count || 10,
    original: text,
  };
  // Say out loud what a short rule leaves unsaid, so FREQ=WEEKLY matches "every week on Tuesday".
  const full: RepeatRule = { ...rule, count: null, until: "", weekStart: 1 };
  if (full.freq === "WEEKLY" && !full.byDay.length) full.byDay = [{ n: 0, day: d.getUTCDay() }];
  if (full.freq === "MONTHLY" && !full.byDay.length && !full.byMonthDay.length) full.byMonthDay = [d.getUTCDate()];
  if (full.freq === "YEARLY" && !full.byDay.length && full.byMonthDay[0] === d.getUTCDate() && full.byMonth.join() === String(d.getUTCMonth() + 1)) {
    full.byMonth = [];
    full.byMonthDay = [];
  }
  full.byDay = [...full.byDay].sort((a, b) => a.day - b.day);
  const wanted = formatRule(full);
  form.days = full.byDay.map((b) => b.day);
  for (const choice of ["day", "week", "weekdays", "monthDay", "monthNth", "year", "custom"] as const) {
    if (formatRule(parseRule(baseRule({ ...form, choice }, day))!) === wanted) return { ...form, choice };
  }
  return form;
}
