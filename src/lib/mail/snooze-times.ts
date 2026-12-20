/**
 * Snooze and reminder choices, worked out in the person's own local time
 * (the browser's clock), the way other mail apps offer them.
 */
export interface SnoozeChoice {
  id: "later" | "tomorrow" | "weekend" | "nextweek";
  label: string;
  at: Date;
}

const MORNING_HOUR = 8;

function atHour(base: Date, dayOffset: number, hour: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, 0, 0, 0);
  return d;
}

export function snoozeChoices(now: Date = new Date()): SnoozeChoice[] {
  const choices: SnoozeChoice[] = [];
  const day = now.getDay(); // 0 Sunday ... 6 Saturday

  // Later today: 3 hours from now, on the hour; only while it is still today
  // and not later than 9 PM.
  const later = new Date(now);
  later.setMinutes(0, 0, 0);
  later.setHours(later.getHours() + 3);
  if (later.getDate() === now.getDate() && later.getHours() <= 21) {
    choices.push({ id: "later", label: "Later today", at: later });
  }

  choices.push({ id: "tomorrow", label: "Tomorrow", at: atHour(now, 1, MORNING_HOUR) });

  // This weekend: Saturday morning. Not offered on Friday evening onwards
  // or during the weekend itself, where "Next week" is the useful choice.
  const daysToSaturday = (6 - day + 7) % 7;
  const fridayEvening = day === 5 && now.getHours() >= 17;
  if (daysToSaturday >= 1 && daysToSaturday <= 5 && !fridayEvening) {
    choices.push({ id: "weekend", label: "This weekend", at: atHour(now, daysToSaturday, MORNING_HOUR) });
  }

  // Next week: the coming Monday morning (a week on if today is Monday).
  const daysToMonday = ((1 - day + 7) % 7) || 7;
  choices.push({ id: "nextweek", label: "Next week", at: atHour(now, daysToMonday, MORNING_HOUR) });

  return choices;
}

/** Value for <input type="datetime-local"> in local time, e.g. 2026-12-21T08:00. */
export function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Short label for a choice's time: "6:00 PM", "Mon 8:00 AM". */
export function formatChoiceTime(at: Date, now: Date = new Date(), hour12 = true): string {
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12 });
  if (at.toDateString() === now.toDateString()) return time;
  const weekday = at.toLocaleDateString([], { weekday: "short" });
  return `${weekday} ${time}`;
}
