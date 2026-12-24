/**
 * Guests of events changed in a phone's calendar app. Those apps only store the
 * event here and expect the server to email the guests, so this compares the
 * event before and after, and writes to the people it concerns.
 */
import type { DatabaseSync } from "node:sqlite";
import { bumpSequence, eventBlocks, mainBlock, readEvent, recurrenceWall, setGuestStatus } from "./event-ics";
import { copyBlock, getProp, type IcsBlock } from "./ics-doc";
import { emailAnswer, emailGuests, invitedAddress, MAX_GUESTS } from "./invites";
import { formatRule, occurrencesBetween, parseRule, type CalendarEvent } from "./recurrence";
import { wallToUtc } from "./timezones";

const DAY = 86_400_000;

type Person = { id: string; email: string; name: string };

export interface PhoneChange {
  /** The event to store. Same object as given when nothing had to be corrected. */
  cal: IcsBlock;
  /** Set when the change can't be accepted. */
  problem?: string;
  /** Emails the people concerned; call it once the event is stored. */
  tell: () => Promise<void>;
}

/** What guests still have ahead of them, compared instead of the files because every app writes those differently. */
function ahead(ev: CalendarEvent | null, now: number): string {
  if (!ev) return "[]";
  return JSON.stringify(occurrencesBetween(ev, now, now + 730 * DAY).map((o) => [o.startMs, o.endMs, o.allDay, o.summary.trim(), o.location.trim(), o.description.trim()]));
}

const instant = (ev: CalendarEvent, wall: number, allDay: boolean) => wallToUtc(wall, allDay ? "UTC" : ev.tz);
const ruleOf = (ev: CalendarEvent) => {
  const rule = parseRule(ev.rule);
  return rule ? formatRule(rule) : ev.rule;
};

/** An event copied in from another calendar already has its history; its guests were invited there. */
function isCopy(cal: IcsBlock, ev: CalendarEvent, now: number): boolean {
  const main = mainBlock(cal) || eventBlocks(cal)[0];
  const c = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z?$/.exec(getProp(main, "CREATED")?.value.trim() || "");
  const created = c ? Date.UTC(+c[1], +c[2] - 1, +c[3], +c[4], +c[5], +c[6]) : now;
  return created < now - DAY || ev.guests.some((g) => g.status !== "waiting");
}

/**
 * A phone can hold an older guest list, so the answers stored here win. A date
 * that got a new time needs new answers.
 */
function keepAnswers(cal: IcsBlock, before: CalendarEvent, after: CalendarEvent) {
  const seriesMoved =
    before.allDay !== after.allDay ||
    ruleOf(before) !== ruleOf(after) ||
    instant(before, before.start, before.allDay) !== instant(after, after.start, after.allDay) ||
    instant(before, before.end, before.allDay) !== instant(after, after.end, after.allDay);
  const main = mainBlock(cal) || eventBlocks(cal)[0];
  for (const block of eventBlocks(cal)) {
    const at = block === main ? null : recurrenceWall(block, after.tz);
    const now = at === null ? after : after.changed.find((c) => c.at === at);
    if (!now) continue;
    const old = at === null ? before : before.changed.find((c) => c.at === at) || { ...before, start: at, end: at + before.end - before.start };
    const moved = at === null ? seriesMoved : seriesMoved || old.start !== now.start || old.end !== now.end;
    for (const g of now.guests) {
      const was = old.guests.find((x) => x.email === g.email)?.status;
      setGuestStatus(block, g.email, moved || !was ? "waiting" : was);
    }
  }
}

const nothing = async () => {};

/** Call before storing what a phone sent. `stored` is the event as it is now, or null for a new one. */
export function phoneChange(db: DatabaseSync, user: Person, stored: IcsBlock | null, sent: IcsBlock, client: string, now = Date.now()): PhoneChange {
  const before = stored && readEvent(stored);
  const after = readEvent(sent);
  const plain: PhoneChange = { cal: sent, tell: nothing };
  // Thunderbird writes to the guests itself; a second email would only confuse them.
  if (!after || /thunderbird/i.test(client)) return plain;
  const own = user.email.toLowerCase();

  // Someone else's meeting: the only thing to pass on is this person's own answer.
  const organizer = (before?.organizer || after.organizer)?.email;
  if (organizer !== own) {
    if (!before || !organizer) return plain;
    const me = invitedAddress(db, user.email, before.guests);
    const answer = after.guests.find((g) => g.email === me)?.status;
    if (!me || !answer || answer === "waiting" || answer === before.guests.find((g) => g.email === me)?.status) return plain;
    return { cal: sent, tell: async () => void (await emailAnswer(db, user, sent, answer)) };
  }

  const had = (before?.guests || []).map((g) => g.email).filter((g) => g !== own);
  const has = after.guests.map((g) => g.email).filter((g) => g !== own);
  if (!had.length && !has.length) return plain;
  if (has.length > MAX_GUESTS && has.length > had.length) return { ...plain, problem: `You can invite up to ${MAX_GUESTS} people to an event.` };
  if (!before && isCopy(sent, after, now)) return plain;

  const cal = copyBlock(sent);
  if (before) keepAnswers(cal, before, after);
  const changed = before !== null && ahead(before, now) !== ahead(after, now);
  // Guests' calendars ignore a change that doesn't carry a higher number.
  if (before && changed && after.sequence <= before.sequence) {
    const main = mainBlock(cal) || eventBlocks(cal)[0];
    for (let n = after.sequence; n <= before.sequence; n++) bumpSequence(main);
  }
  const upcoming = ahead(after, now) !== "[]";
  const removed = had.filter((g) => !has.includes(g));
  const added = has.filter((g) => !had.includes(g));
  const stayed = has.filter((g) => had.includes(g));
  return {
    cal,
    tell: async () => {
      if (stored && removed.length && ahead(before, now) !== "[]") await emailGuests(db, user, stored, "cancelled", removed);
      if (added.length && upcoming) await emailGuests(db, user, cal, "invited", added);
      if (stayed.length && changed) await emailGuests(db, user, cal, "updated", stayed);
    },
  };
}

/** Call after a phone deleted an event. */
export async function phoneDelete(db: DatabaseSync, user: Person, stored: IcsBlock, client: string, now = Date.now()) {
  const ev = readEvent(stored);
  if (!ev || ev.organizer?.email !== user.email.toLowerCase() || /thunderbird/i.test(client) || ahead(ev, now) === "[]") return;
  await emailGuests(db, user, stored, "cancelled", ev.guests.map((g) => g.email));
}
