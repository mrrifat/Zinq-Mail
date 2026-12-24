/** Sends event reminders: a notification on the person's devices, or an email when none has notifications on. */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { formatEmailDate, getEmailTranslator, getUserEmailLocale } from "../mail/email-i18n";
import { allocateImapUid, notifyMailboxChange } from "../mail/imap-store";
import { renderSystemEmail, webmailUrl } from "../mail/system-email";
import { sendWebPushToUser } from "../push";
import { ensureReminderTable, nextReminder, reminderZone, syncEventReminder } from "./reminder-queue";
import { occurrencesBetween, type CalendarEvent, type Occurrence } from "./recurrence";
import { EVENT_COLUMNS, eventOf, type EventRow } from "./store";

const HOUR = 3_600_000;

export type PushSender = typeof sendWebPushToUser;

/** "Thu, 24 December, 10:00 – 10:30" in the person's language and zone. */
export function describeWhen(o: Pick<Occurrence, "startMs" | "endMs" | "allDay">, zone: string, locale: string): string {
  const day: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "long", timeZone: o.allDay ? "UTC" : zone };
  if (o.allDay) {
    const last = o.endMs - 24 * HOUR;
    const first = formatEmailDate(o.startMs, locale, day);
    return last > o.startMs ? `${first} – ${formatEmailDate(last, locale, day)}` : first;
  }
  const time: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", timeZone: zone };
  const sameDay = formatEmailDate(o.startMs, "en", day) === formatEmailDate(o.endMs, "en", day);
  const end = formatEmailDate(o.endMs, locale, sameDay ? time : { ...day, ...time });
  return `${formatEmailDate(o.startMs, locale, { ...day, ...time })}${o.endMs > o.startMs ? ` – ${end}` : ""}`;
}

function putInInbox(db: DatabaseSync, userId: string, email: string, o: Occurrence, when: string) {
  const locale = getUserEmailLocale(db, userId);
  const t = getEmailTranslator(locale);
  const subject = t("calendar.reminderSubject", { title: o.summary, when });
  const facts: Array<[string, string]> = [[t("calendar.when"), when], ...(o.location ? ([[t("calendar.where"), o.location]] as Array<[string, string]>) : [])];
  const { text, html } = renderSystemEmail({
    locale,
    subject,
    heading: o.summary,
    sentBecause: t("calendar.reminderSentBecause"),
    paragraphs: [t("calendar.reminderBody", { title: o.summary })],
    facts,
    action: { label: t("calendar.openCalendar"), url: `${webmailUrl()}/calendar` },
    footnote: t("calendar.reminderFootnote"),
  });
  const id = crypto.randomUUID();
  const domain = process.env.ZINQ_DEFAULT_DOMAIN || email.split("@")[1] || "zinq.local";
  db.prepare(
    `INSERT INTO messages (
      id, user_id, thread_id, folder, from_email, from_name, to_emails,
      subject, snippet, text_body, html_body, is_read, imap_uid, message_id_header,
      auth_spf, auth_dkim, auth_dmarc
    ) VALUES (?, ?, ?, 'inbox', ?, 'Zinq Calendar', ?, ?, ?, ?, ?, 0, ?, ?, 'pass', 'pass', 'pass')`
  ).run(id, userId, id, `no-reply@${domain}`, JSON.stringify([email]), subject, text.slice(0, 140), text, html, allocateImapUid(db, userId, "inbox"), `<${id}@zinq-calendar>`);
  notifyMailboxChange(userId, "inbox");
}

/** Reminders set on phones before Zinq sent any: gives each of those events its next reminder. Safe to repeat. */
export function startStoredReminders(db: DatabaseSync, now = Date.now()): number {
  ensureReminderTable(db);
  let started = 0;
  for (let last = ""; ; ) {
    const rows = db
      .prepare(
        `SELECT ${EVENT_COLUMNS} FROM calendar_events e WHERE id > ? AND ics_raw LIKE '%VALARM%'
           AND NOT EXISTS (SELECT 1 FROM calendar_reminders r WHERE r.event_id = e.id) ORDER BY id LIMIT 500`
      )
      .all(last) as unknown as EventRow[];
    if (!rows.length) return started;
    last = rows[rows.length - 1].id;
    for (const row of rows) {
      try {
        syncEventReminder(db, row, eventOf(row), now);
        started++;
      } catch (err) {
        console.warn("[Zinq Calendar] stored reminder skipped:", row.id, err);
      }
    }
  }
}

export async function processDueReminders(db: DatabaseSync, now = Date.now(), push: PushSender = sendWebPushToUser): Promise<{ sent: number }> {
  ensureReminderTable(db);
  const due = db.prepare("SELECT event_id, user_id, fire_at, occurrence, start_at FROM calendar_reminders WHERE fire_at <= ? ORDER BY fire_at LIMIT 200").all(new Date(now).toISOString()) as Array<{
    event_id: string;
    user_id: string;
    fire_at: string;
    occurrence: string;
    start_at: string;
  }>;
  let sent = 0;
  for (const row of due) {
    try {
      const stored = db.prepare(`SELECT ${EVENT_COLUMNS} FROM calendar_events WHERE id = ?`).get(row.event_id) as EventRow | undefined;
      const ev = stored ? eventOf(stored) : null;
      const zone = ev ? reminderZone(db, row.user_id, ev) : "UTC";
      const fired = Date.parse(row.fire_at);
      // Move on first: two workers must never send the same reminder, and a failed send must not repeat for ever.
      const late = now - fired > HOUR;
      const next = ev && nextReminder(ev, late ? now : fired, zone);
      const moved = next
        ? db
            .prepare("UPDATE calendar_reminders SET fire_at = ?, occurrence = ?, start_at = ? WHERE event_id = ? AND fire_at = ?")
            .run(new Date(next.fireAt).toISOString(), next.occurrence.key, new Date(next.startMs).toISOString(), row.event_id, row.fire_at)
        : db.prepare("DELETE FROM calendar_reminders WHERE event_id = ? AND fire_at = ?").run(row.event_id, row.fire_at);
      if (Number(moved.changes ?? 0) !== 1 || !ev) continue;
      // After downtime, a reminder for something that already started is only noise.
      if (late && Date.parse(row.start_at) < now) continue;
      const user = db.prepare("SELECT email, status FROM users WHERE id = ?").get(row.user_id) as { email: string; status: string } | undefined;
      const o = findOccurrence(ev, row.occurrence, Date.parse(row.start_at));
      if (!o || user?.status !== "active") continue;
      const when = describeWhen(o, zone, getUserEmailLocale(db, row.user_id));
      const result = await push(row.user_id, {
        title: o.summary,
        body: o.location ? `${when}\n${o.location}` : when,
        url: "/calendar",
        tag: `event-${row.event_id}-${row.occurrence}`,
      }).catch(() => ({ sent: 0 }));
      if (result.sent === 0) putInInbox(db, row.user_id, user.email, o, when);
      sent++;
    } catch (err) {
      console.error("[Zinq Calendar] reminder failed:", row.event_id, err);
    }
  }
  return { sent };
}

function findOccurrence(ev: CalendarEvent, key: string, startMs: number): Occurrence | undefined {
  return occurrencesBetween(ev, startMs - 48 * HOUR, startMs + 48 * HOUR).find((o) => o.key === key);
}
