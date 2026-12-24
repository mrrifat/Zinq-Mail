/** Invitations: sending them to guests, and reading the calendar mail that comes back. */
import type { DatabaseSync } from "node:sqlite";
import { getEmailTranslator, getUserEmailLocale } from "../mail/email-i18n";
import type { SendMailInput } from "../mail/sender";
import { escapeHtml, renderSystemEmail } from "../mail/system-email";
import {
  eventBlocks,
  finishCalendar,
  forEmail,
  mailAddress,
  mainBlock,
  PARTSTAT,
  readEvent,
  recurrenceWall,
  setGuestStatus,
  uidOf,
} from "./event-ics";
import { copyBlock, getProp, parseIcs, setProp, writeIcs, type IcsBlock } from "./ics-doc";
import { occurrenceKey, type CalendarEvent, type EventGuest } from "./recurrence";
import { reminderZone } from "./reminder-queue";
import { describeWhen } from "./reminders";
import { calendarOf, deleteFromEvent, EVENT_COLUMNS, removeEvent, saveCalendar, type EventRow } from "./store";
import { wallToUtc } from "./timezones";

export const MAX_GUESTS = 50;

export type InviteKind = "invited" | "updated" | "cancelled";
type Person = { id: string; email: string; name: string };
type Answer = Exclude<EventGuest["status"], "waiting">;

/** Loaded only when mail is really sent: the sender itself reads calendar mail through this file. */
async function send(input: SendMailInput) {
  const { sendEmail } = await import("../mail/sender");
  return sendEmail(input);
}

function calendarAttachment(cal: IcsBlock, method: string) {
  const content = Buffer.from(writeIcs(cal), "utf8");
  return {
    filename: "invite.ics",
    contentType: `text/calendar; method=${method}; charset=UTF-8`,
    size: content.length,
    contentBase64: content.toString("base64"),
  };
}

/** The date an email talks about: the changed one, or the event's (first) date. */
function describe(db: DatabaseSync, userId: string, ev: CalendarEvent, only: number | undefined, locale: string) {
  const one = only === undefined ? undefined : ev.changed.find((c) => c.at === only);
  const d = one || (only === undefined ? ev : { ...ev, start: only, end: only + (ev.end - ev.start) });
  const zone = d.allDay ? "UTC" : ev.tz;
  const showIn = reminderZone(db, userId, ev);
  const when = describeWhen({ startMs: wallToUtc(d.start, zone), endMs: wallToUtc(d.end, zone), allDay: d.allDay }, showIn, locale);
  return { title: d.summary, location: d.location, notes: d.description, when: d.allDay ? when : `${when} (${showIn.replace(/_/g, " ")})`, guests: d.guests };
}

/**
 * Emails guests about an event. One message goes to all of them, as every
 * calendar does, so guests can see who else is coming.
 */
export async function emailGuests(
  db: DatabaseSync,
  organizer: Person,
  cal: IcsBlock,
  kind: InviteKind,
  to: string[],
  only?: number
): Promise<{ sent: number; failed: string[] }> {
  const ev = readEvent(cal);
  const guests = to.filter((g) => g !== organizer.email.toLowerCase());
  if (!ev || !guests.length) return { sent: 0, failed: [] };
  const main = mainBlock(cal) || eventBlocks(cal)[0];
  let events = eventBlocks(cal);
  if (only !== undefined) {
    const one = events.find((b) => b !== main && recurrenceWall(b, ev.tz) === only) || copyBlock(main);
    if (!getProp(one, "RECURRENCE-ID")) {
      // One date of a series was removed: name just that date.
      const start = getProp(main, "DTSTART")!;
      const stamp = occurrenceKey(only).replace(/[-:]/g, "");
      const value = ev.allDay ? stamp.slice(0, 8) : ev.tz === "UTC" ? `${stamp}Z` : stamp;
      for (const name of ["RRULE", "EXDATE", "RDATE", "DTEND", "DURATION"]) setProp(one, name, null);
      setProp(one, "DTSTART", value, start.params);
      setProp(one, "RECURRENCE-ID", value, start.params);
    }
    events = [one];
  }
  const method = kind === "cancelled" ? "CANCEL" : "REQUEST";
  const file = forEmail(cal, method, events);

  const locale = getUserEmailLocale(db, organizer.id);
  const t = getEmailTranslator(locale);
  const info = describe(db, organizer.id, ev, only, locale);
  const name = organizer.name || organizer.email;
  const intro = t(`calendar.${kind}Body`, { name, title: info.title });
  const facts: Array<[string, string]> = [
    [t("calendar.when"), info.when],
    ...(info.location ? ([[t("calendar.where"), info.location]] as Array<[string, string]>) : []),
    ...(ev.rule && only === undefined && kind !== "cancelled" ? ([[t("calendar.repeats"), t("calendar.repeatsYes")]] as Array<[string, string]>) : []),
  ];
  const outro = kind === "cancelled" ? "" : t("calendar.howToAnswer");
  const text = [intro, facts.map(([k, v]) => `${k}: ${v}`).join("\n"), kind === "cancelled" ? "" : info.notes, outro].filter(Boolean).join("\n\n");
  const subject = t(`calendar.${kind}Subject`, { title: info.title, when: info.when });
  const { html } = renderSystemEmail({
    locale,
    subject,
    heading: info.title,
    paragraphs: [intro, ...(info.notes && kind !== "cancelled" ? [info.notes] : [])],
    facts,
    footnote: outro || undefined,
    // It goes out as the organizer, so their name is at the top, not ours.
    brand: { name, logoUrl: "" },
    hideZinq: true,
  });
  try {
    const result = await send({
      senderUserId: organizer.id,
      fromEmail: organizer.email,
      fromName: organizer.name,
      to: guests,
      subject,
      textBody: text,
      htmlBody: html,
      attachments: [calendarAttachment(file, method)],
    });
    const failed = result.outcomes.filter((o) => o.status === "failed").map((o) => o.recipient);
    return { sent: guests.length - failed.length, failed };
  } catch (err) {
    console.warn("[Zinq Calendar] invitation not sent:", err);
    return { sent: 0, failed: guests };
  }
}

/** The address in the guest list that belongs to this person: their own, or an alias that comes only to them. */
export function invitedAddress(db: DatabaseSync, email: string, guests: Array<{ email: string }>): string {
  const own = email.toLowerCase();
  if (guests.some((g) => g.email === own)) return own;
  for (const g of guests) {
    const alias = db.prepare("SELECT targets FROM aliases WHERE lower(address) = ?").get(g.email) as { targets: string } | undefined;
    try {
      const targets = (JSON.parse(alias?.targets || "[]") as string[]).map((x) => x.toLowerCase());
      if (targets.length === 1 && targets[0] === own) return g.email;
    } catch {
      // A malformed alias matches nobody.
    }
  }
  return "";
}

/** Tells the organizer yes, maybe or no. */
export async function emailAnswer(
  db: DatabaseSync,
  person: Person,
  cal: IcsBlock,
  status: Answer,
  reply: { inReplyTo?: string; threadId?: string } = {}
): Promise<boolean> {
  const ev = readEvent(cal);
  const main = mainBlock(cal) || eventBlocks(cal)[0];
  if (!ev?.organizer || ev.organizer.email === person.email.toLowerCase()) return false;
  const guest = invitedAddress(db, person.email, ev.guests) || person.email.toLowerCase();
  const answer = copyBlock(main);
  const cn = person.name ? `;CN="${person.name.replace(/["\r\n]/g, " ")}"` : "";
  setProp(answer, "ATTENDEE", `mailto:${guest}`, `;PARTSTAT=${PARTSTAT[status]}${cn}`);
  for (const name of ["DESCRIPTION", "X-ALT-DESC"]) setProp(answer, name, null);
  const locale = getUserEmailLocale(db, person.id);
  const t = getEmailTranslator(locale);
  const body = t(`calendar.${status}Body`, { name: person.name || guest, title: ev.summary });
  try {
    await send({
      senderUserId: person.id,
      fromEmail: guest,
      fromName: person.name,
      to: [ev.organizer.email],
      subject: t(`calendar.${status}Subject`, { title: ev.summary }),
      textBody: body,
      htmlBody: `<p>${escapeHtml(body)}</p>`,
      inReplyTo: reply.inReplyTo || undefined,
      threadId: reply.threadId || undefined,
      attachments: [calendarAttachment(forEmail(cal, "REPLY", [answer]), "REPLY")],
    });
    return true;
  } catch (err) {
    console.warn("[Zinq Calendar] answer not sent:", err);
    return false;
  }
}

export const methodOf = (cal: IcsBlock) => (getProp(cal, "METHOD")?.value || "PUBLISH").trim().toUpperCase();

export function findEventByUid(db: DatabaseSync, userId: string, uid: string): EventRow | undefined {
  return db.prepare(`SELECT ${EVENT_COLUMNS} FROM calendar_events WHERE user_id = ? AND uid = ?`).get(userId, uid) as EventRow | undefined;
}

/**
 * Puts an invitation into a stored event: the whole event, or only the one
 * date it is about. The person's own reminders stay, the sender's are dropped.
 */
export function mergeInvite(stored: IcsBlock | null, invite: IcsBlock, reminders: IcsBlock[]): IcsBlock {
  const incoming = copyBlock(invite);
  setProp(incoming, "METHOD", null);
  const uid = uidOf(eventBlocks(incoming)[0]);
  incoming.blocks = incoming.blocks.filter((b) => b.name === "VTIMEZONE" || (b.name === "VEVENT" && uidOf(b) === uid));
  for (const b of eventBlocks(incoming)) b.blocks = reminders.map(copyBlock);
  if (!stored || mainBlock(incoming)) return finishCalendar(incoming);
  const result = copyBlock(stored);
  const tz = readEvent(result)?.tz || "UTC";
  for (const one of eventBlocks(incoming)) {
    const at = recurrenceWall(one, tz);
    result.blocks = result.blocks.filter((b) => b.name !== "VEVENT" || recurrenceWall(b, tz) !== at);
    result.blocks.push(one);
  }
  result.blocks.push(...incoming.blocks.filter((b) => b.name === "VTIMEZONE"));
  return finishCalendar(result);
}

export interface CalendarMail {
  fromEmail: string;
  /** The DMARC result: "pass" proves the sender's address. */
  dmarc: string;
  attachments: Array<{ filename?: string; contentType?: string; content: Buffer }>;
}

export function isCalendarFile(filename: string | undefined, contentType: string | undefined): boolean {
  return /\.ics$/i.test(filename || "") || /^(text\/calendar|application\/ics)\b/i.test(contentType || "");
}

/**
 * Reads calendar mail as it arrives. Guests' answers are noted on the event,
 * and an organizer's changes or cancellation reach an event the person already
 * has. A new invitation is never added by itself: they answer it first.
 * Never throws, so calendar trouble can't stop mail.
 */
export function handleCalendarMail(db: DatabaseSync, userId: string, mail: CalendarMail): "" | "answer" | "update" | "cancel" {
  try {
    const file = mail.attachments.find((a) => isCalendarFile(a.filename, a.contentType) && a.content.length < 1_000_000);
    const cal = file && parseIcs(file.content.toString("utf8"));
    const first = cal && eventBlocks(cal)[0];
    if (!cal || !first || !uidOf(first)) return "";
    const from = mail.fromEmail.trim().toLowerCase();
    const row = findEventByUid(db, userId, uidOf(first));
    if (!row) return "";
    const stored = calendarOf(row);
    const ev = readEvent(stored);
    if (!ev) return "";
    const target = { id: row.id, calendarId: row.calendar_id, userId };
    const method = methodOf(cal);
    const sequence = (b: IcsBlock) => Number(getProp(b, "SEQUENCE")?.value) || 0;

    if (method === "REPLY") {
      // Only the guest can answer for themselves, and only on an event this person organizes.
      const user = db.prepare("SELECT email FROM users WHERE id = ?").get(userId) as { email: string } | undefined;
      if (mail.dmarc === "fail" || ev.organizer?.email !== user?.email.toLowerCase()) return "";
      let changed = false;
      for (const answer of eventBlocks(cal)) {
        const line = answer.props.find((p) => p.name === "ATTENDEE" && mailAddress(p) === from);
        const status = (Object.keys(PARTSTAT) as Array<EventGuest["status"]>).find((k) => new RegExp(`PARTSTAT="?${PARTSTAT[k]}\\b`, "i").test(line?.params || ""));
        if (!line || !status) continue;
        const at = recurrenceWall(answer, ev.tz);
        const main = mainBlock(stored);
        let block = at === null ? main : eventBlocks(stored).find((b) => recurrenceWall(b, ev.tz) === at);
        if (!block && main && at !== null && ev.rule) {
          // An answer for one date of a series: that date gets its own guest list.
          block = copyBlock(main);
          for (const name of ["RRULE", "EXDATE", "RDATE", "DURATION"]) setProp(block, name, null);
          const start = getProp(main, "DTSTART")!;
          const stamp = (wall: number) => {
            const s = occurrenceKey(wall).replace(/[-:]/g, "");
            return ev.allDay ? s.slice(0, 8) : ev.tz === "UTC" ? `${s}Z` : s;
          };
          const params = ev.allDay ? ";VALUE=DATE" : ev.tz === "UTC" ? "" : `;TZID=${ev.tz}`;
          setProp(block, "DTSTART", stamp(at), params || start.params);
          setProp(block, "DTEND", stamp(at + ev.end - ev.start), params);
          setProp(block, "RECURRENCE-ID", stamp(at), params);
          stored.blocks.push(block);
        }
        // An answer to an older version of the event says nothing about the new time.
        if (!block || (getProp(answer, "SEQUENCE") && sequence(answer) < sequence(block))) continue;
        changed = setGuestStatus(block, from, status) || changed;
      }
      if (changed) saveCalendar(db, target, stored);
      return changed ? "answer" : "";
    }

    // Changes from the organizer: their address must be proven, or anyone could move someone's meetings.
    if (mail.dmarc !== "pass" || !ev.organizer || ev.organizer.email !== from) return "";
    if (method === "CANCEL") {
      const at = recurrenceWall(first, ev.tz);
      if (at === null) removeEvent(db, row);
      else {
        const left = deleteFromEvent(stored, "this", occurrenceKey(at)).after;
        if (left && ev.rule) saveCalendar(db, target, left);
        else removeEvent(db, row);
      }
      return "cancel";
    }
    if (method === "REQUEST") {
      const main = mainBlock(stored) || eventBlocks(stored)[0];
      const newer = mainBlock(cal);
      if (newer && sequence(newer) < sequence(main)) return "";
      if (readEvent(cal)?.organizer?.email !== from) return "";
      saveCalendar(db, target, mergeInvite(stored, cal, main.blocks.filter((b) => b.name === "VALARM")));
      return "update";
    }
    return "";
  } catch (err) {
    console.warn("[Zinq Calendar] calendar mail skipped:", err);
    return "";
  }
}
