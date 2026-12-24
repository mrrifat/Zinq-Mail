/**
 * Which event reminder comes next. Each event with reminders has one row: the
 * next moment to remind. The worker sends it and moves the row to the one after.
 */
import type { DatabaseSync } from "node:sqlite";
import { getUserPreferences } from "../settings/preferences";
import { occurrencesBetween, type CalendarEvent, type Occurrence } from "./recurrence";
import { isValidTimezone, wallToUtc } from "./timezones";

const DAY = 86_400_000;
const readyDbs = new WeakSet<object>();

export function ensureReminderTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS calendar_reminders (
      event_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      fire_at TEXT NOT NULL,
      occurrence TEXT NOT NULL DEFAULT '',
      start_at TEXT NOT NULL
    )`
  ).run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_calendar_reminders_fire ON calendar_reminders(fire_at)").run();
  readyDbs.add(db);
}

/** The zone this person's reminders are written in, and where an all-day event's midnight is. */
export function reminderZone(db: DatabaseSync, userId: string, ev: CalendarEvent): string {
  const chosen = getUserPreferences(db, userId).timezone;
  if (chosen && chosen !== "UTC" && isValidTimezone(chosen)) return chosen;
  return ev.homeTz || (ev.allDay ? "UTC" : ev.tz);
}

/** The first reminder after a moment, or null when none is left. */
export function nextReminder(ev: CalendarEvent, afterMs: number, zone: string): { fireAt: number; startMs: number; occurrence: Occurrence } | null {
  const minutes = [...ev.reminders, ...ev.changed.flatMap((c) => c.reminders)];
  if (!minutes.length) return null;
  const least = Math.min(...minutes) * 60_000;
  const most = Math.max(...minutes) * 60_000;
  // Look a week ahead first; only events that rarely repeat need a longer look.
  for (const ahead of ev.rule ? [8 * DAY, 400 * DAY, 3700 * DAY] : [36_500 * DAY]) {
    let best: { fireAt: number; startMs: number; occurrence: Occurrence } | null = null;
    for (const o of occurrencesBetween(ev, afterMs + least - DAY, afterMs + most + ahead + DAY)) {
      const startMs = o.allDay ? wallToUtc(o.startMs, zone) : o.startMs;
      for (const m of o.reminders) {
        const fireAt = startMs - m * 60_000;
        if (fireAt > afterMs && (!best || fireAt < best.fireAt)) best = { fireAt, startMs, occurrence: o };
      }
    }
    if (best && best.fireAt <= afterMs + ahead) return best;
    if (best && !ev.rule) return best;
  }
  return null;
}

/** Call after every change to an event; pass null when it is gone. */
export function syncEventReminder(db: DatabaseSync, row: { id: string; user_id: string }, ev: CalendarEvent | null, afterMs = Date.now()) {
  ensureReminderTable(db);
  db.prepare("DELETE FROM calendar_reminders WHERE event_id = ?").run(row.id);
  const next = ev && nextReminder(ev, afterMs, reminderZone(db, row.user_id, ev));
  if (!next) return;
  db.prepare("INSERT INTO calendar_reminders (event_id, user_id, fire_at, occurrence, start_at) VALUES (?, ?, ?, ?, ?)").run(
    row.id,
    row.user_id,
    new Date(next.fireAt).toISOString(),
    next.occurrence.key,
    new Date(next.startMs).toISOString()
  );
}
