/**
 * An event's calendar file is its one true copy: phones read and write it over
 * CalDAV, invitations carry it, and the web calendar changes only the lines it
 * needs, so nothing another app stored there gets lost.
 */
import {
  copyBlock,
  escapeText,
  getParam,
  getProp,
  parseIcs,
  quoteParam,
  setProp,
  unescapeText,
  type IcsBlock,
  type IcsProp,
} from "./ics-doc";
import type { CalendarEvent, EventDetails, EventGuest } from "./recurrence";
import { normalizeTzid, utcToWall, vtimezoneLines, wallToUtc } from "./timezones";

const DAY = 86_400_000;
const MIN = 60_000;

const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "");
export const utcStamp = (ms: number) => `${stamp(ms)}Z`;
const dateStamp = (ms: number) => stamp(ms).slice(0, 8);

type When = { kind: "date"; wall: number } | { kind: "utc"; ms: number } | { kind: "zone"; wall: number; tz: string };

function readWhen(value: string, tzid: string, fallbackTz: string): When | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(value.trim());
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  if (!m[4]) return { kind: "date", wall };
  if (m[7]) return { kind: "utc", ms: wall };
  return { kind: "zone", wall, tz: normalizeTzid(tzid) || fallbackTz };
}

/** The same moment as wall time in the event's zone. */
function toWall(w: When, tz: string): number {
  if (w.kind === "date") return w.wall;
  if (w.kind === "utc") return utcToWall(w.ms, tz);
  return w.tz === tz ? w.wall : utcToWall(wallToUtc(w.wall, w.tz), tz);
}

/** ISO 8601 duration ("-PT15M", "P1D") in milliseconds. */
export function durationMs(text: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(text.trim());
  if (!m || !/\d/.test(text)) return null;
  const n = (i: number) => Number(m[i] || 0);
  const ms = (n(2) * 7 + n(3)) * DAY + n(4) * 60 * MIN + n(5) * MIN + n(6) * 1000;
  return m[1] === "-" ? -ms : ms;
}

const STATUS: Record<string, EventGuest["status"]> = { ACCEPTED: "accepted", TENTATIVE: "tentative", DECLINED: "declined" };
export const PARTSTAT: Record<EventGuest["status"], string> = {
  accepted: "ACCEPTED",
  tentative: "TENTATIVE",
  declined: "DECLINED",
  waiting: "NEEDS-ACTION",
};

export const mailAddress = (p: IcsProp | undefined) => {
  const email = (p?.value || "").replace(/^mailto:/i, "").trim().toLowerCase();
  // Some apps put an internal address in the value and the real one in EMAIL=.
  return /^[^\s@]+@[^\s@]+$/.test(email) ? email : getParam(p, "EMAIL").toLowerCase();
};

function readGuests(ev: IcsBlock): EventGuest[] {
  const organizer = mailAddress(getProp(ev, "ORGANIZER"));
  const seen = new Set<string>();
  return ev.props
    .filter((p) => p.name === "ATTENDEE")
    .map((p) => ({ email: mailAddress(p), name: getParam(p, "CN"), status: STATUS[getParam(p, "PARTSTAT").toUpperCase()] || ("waiting" as const) }))
    .filter((g) => g.email && g.email !== organizer && !seen.has(g.email) && seen.add(g.email));
}

function readReminders(ev: IcsBlock, startWall: number, endWall: number, tz: string): number[] {
  const out = new Set<number>();
  for (const alarm of ev.blocks) {
    if (alarm.name !== "VALARM") continue;
    const trigger = getProp(alarm, "TRIGGER");
    if (!trigger) continue;
    const span = durationMs(trigger.value);
    let before: number;
    if (span !== null) {
      before = -span - (getParam(trigger, "RELATED").toUpperCase() === "END" ? endWall - startWall : 0);
    } else {
      const at = readWhen(trigger.value, "", "UTC");
      if (!at || at.kind !== "utc") continue;
      before = startWall - utcToWall(at.ms, tz);
      // Apple writes a 1976 alarm to say "no reminder".
      if (before > 400 * DAY) continue;
    }
    out.add(Math.round(before / MIN));
  }
  return [...out].sort((a, b) => b - a).slice(0, 5);
}

function readDetails(ev: IcsBlock, tz: string, fallbackTz: string): (EventDetails & { reminders: number[] }) | null {
  const startProp = getProp(ev, "DTSTART");
  const startAt = startProp && readWhen(startProp.value, getParam(startProp, "TZID"), fallbackTz);
  if (!startProp || !startAt) return null;
  const allDay = startAt.kind === "date";
  const start = toWall(startAt, tz);
  const endProp = getProp(ev, "DTEND");
  const endAt = endProp && readWhen(endProp.value, getParam(endProp, "TZID"), fallbackTz);
  const span = durationMs(getProp(ev, "DURATION")?.value || "");
  let end = endAt ? toWall(endAt, tz) : span !== null ? start + span : allDay ? start + DAY : start;
  if (allDay && end <= start) end = start + DAY;
  if (end < start) end = start;
  const text = (name: string) => unescapeText(getProp(ev, name)?.value || "").trim();
  return {
    summary: text("SUMMARY") || "(No title)",
    description: text("DESCRIPTION"),
    location: text("LOCATION"),
    start,
    end,
    allDay,
    guests: readGuests(ev),
    reminders: readReminders(ev, start, end, tz),
  };
}

export const eventBlocks = (cal: IcsBlock) => cal.blocks.filter((b) => b.name === "VEVENT");
export const mainBlock = (cal: IcsBlock) => eventBlocks(cal).find((b) => !getProp(b, "RECURRENCE-ID"));
export const uidOf = (b: IcsBlock) => (getProp(b, "UID")?.value || "").trim();

function eventZone(ev: IcsBlock, fallbackTz: string): string {
  const p = getProp(ev, "DTSTART");
  const at = p && readWhen(p.value, getParam(p, "TZID"), fallbackTz);
  return at?.kind === "zone" ? at.tz : "UTC";
}

function wallList(ev: IcsBlock, name: string, tz: string, fallbackTz: string): number[] {
  return ev.props
    .filter((p) => p.name === name)
    .flatMap((p) => p.value.split(",").map((v) => readWhen(v.split("/")[0], getParam(p, "TZID"), fallbackTz)))
    .filter((w): w is When => Boolean(w))
    .map((w) => toWall(w, tz));
}

export function recurrenceWall(ev: IcsBlock, tz: string, fallbackTz = "UTC"): number | null {
  const p = getProp(ev, "RECURRENCE-ID");
  const at = p && readWhen(p.value, getParam(p, "TZID"), fallbackTz);
  return at ? toWall(at, tz) : null;
}

/** Null when the file holds no event with a usable start. */
export function readEvent(cal: IcsBlock, fallbackTz = "UTC"): CalendarEvent | null {
  // An invitation to one date of a repeating event has only that date.
  const main = mainBlock(cal) || eventBlocks(cal)[0];
  if (!main) return null;
  const tz = eventZone(main, fallbackTz);
  const details = readDetails(main, tz, fallbackTz);
  if (!details) return null;
  const uid = uidOf(main);
  const organizer = getProp(main, "ORGANIZER");
  const organizerEmail = mailAddress(organizer);
  return {
    ...details,
    uid,
    tz,
    homeTz: normalizeTzid(getProp(main, "X-ZINQ-TZ")?.value || ""),
    rule: getProp(main, "RRULE")?.value.trim() || "",
    skipped: wallList(main, "EXDATE", tz, fallbackTz),
    added: wallList(main, "RDATE", tz, fallbackTz),
    changed: eventBlocks(cal)
      .filter((b) => b !== main && uidOf(b) === uid)
      .flatMap((b) => {
        const at = recurrenceWall(b, tz, fallbackTz);
        const d = readDetails(b, tz, fallbackTz);
        return at !== null && d ? [{ ...d, at, cancelled: getProp(b, "STATUS")?.value.toUpperCase() === "CANCELLED" }] : [];
      }),
    organizer: organizerEmail ? { email: organizerEmail, name: getParam(organizer, "CN") } : null,
    sequence: Number(getProp(main, "SEQUENCE")?.value) || 0,
    busy: getProp(main, "TRANSP")?.value.toUpperCase() !== "TRANSPARENT" && getProp(main, "STATUS")?.value.toUpperCase() !== "CANCELLED",
  };
}

export function newCalendar(uid: string): IcsBlock {
  return {
    name: "VCALENDAR",
    props: [
      { name: "VERSION", params: "", value: "2.0" },
      { name: "PRODID", params: "", value: "-//Zinq Mail//Calendar//EN" },
    ],
    blocks: [{ name: "VEVENT", props: [{ name: "UID", params: "", value: uid }], blocks: [] }],
  };
}

export function setText(ev: IcsBlock, d: Pick<EventDetails, "summary" | "description" | "location">) {
  setProp(ev, "SUMMARY", escapeText(d.summary));
  if (d.description !== unescapeText(getProp(ev, "DESCRIPTION")?.value || "").trim()) setProp(ev, "X-ALT-DESC", null);
  setProp(ev, "DESCRIPTION", d.description ? escapeText(d.description) : null);
  if (d.location !== unescapeText(getProp(ev, "LOCATION")?.value || "").trim()) setProp(ev, "X-APPLE-STRUCTURED-LOCATION", null);
  setProp(ev, "LOCATION", d.location ? escapeText(d.location) : null);
}

/** Writes a time line: a plain date, UTC, or the clock time in a named zone. */
export function setWhen(ev: IcsBlock, name: string, wall: number | null, tz: string, allDay: boolean) {
  if (wall === null) setProp(ev, name, null);
  else if (allDay) setProp(ev, name, dateStamp(wall), ";VALUE=DATE");
  else if (tz === "UTC") setProp(ev, name, `${stamp(wall)}Z`);
  else setProp(ev, name, stamp(wall), `;TZID=${tz}`);
}

export function setTimes(ev: IcsBlock, start: number, end: number, tz: string, allDay: boolean) {
  setWhen(ev, "DTSTART", start, tz, allDay);
  setProp(ev, "DURATION", null);
  setWhen(ev, "DTEND", end, tz, allDay);
}

export function setSkipped(ev: IcsBlock, walls: number[], tz: string, allDay: boolean) {
  setProp(ev, "EXDATE", null);
  for (const wall of [...new Set(walls)].sort((a, b) => a - b)) {
    ev.props.push(
      allDay
        ? { name: "EXDATE", params: ";VALUE=DATE", value: dateStamp(wall) }
        : { name: "EXDATE", params: tz === "UTC" ? "" : `;TZID=${tz}`, value: `${stamp(wall)}${tz === "UTC" ? "Z" : ""}` }
    );
  }
}

export function setReminders(ev: IcsBlock, minutes: number[]) {
  ev.blocks = ev.blocks.filter((b) => b.name !== "VALARM");
  for (const m of [...new Set(minutes)]) {
    ev.blocks.push({
      name: "VALARM",
      props: [
        { name: "ACTION", params: "", value: "DISPLAY" },
        { name: "DESCRIPTION", params: "", value: "Reminder" },
        { name: "TRIGGER", params: "", value: `${m > 0 ? "-" : ""}PT${Math.abs(m)}M` },
      ],
      blocks: [],
    });
  }
}

export function setGuests(ev: IcsBlock, organizer: { email: string; name: string }, guests: EventGuest[]) {
  setProp(ev, "ATTENDEE", null);
  setProp(ev, "ORGANIZER", guests.length ? `mailto:${organizer.email}` : null, organizer.name ? `;CN=${quoteParam(organizer.name)}` : "");
  for (const g of guests) {
    ev.props.push({
      name: "ATTENDEE",
      params: `;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=${PARTSTAT[g.status]};RSVP=TRUE${g.name ? `;CN=${quoteParam(g.name)}` : ""}`,
      value: `mailto:${g.email}`,
    });
  }
}

/** Records one guest's answer. False when they aren't on the guest list. */
export function setGuestStatus(ev: IcsBlock, email: string, status: EventGuest["status"]): boolean {
  const line = ev.props.find((p) => p.name === "ATTENDEE" && mailAddress(p) === email);
  if (!line) return false;
  line.params = `${line.params.replace(/;(PARTSTAT|RSVP)=("[^"]*"|[^;]*)/gi, "")};PARTSTAT=${PARTSTAT[status]}${status === "waiting" ? ";RSVP=TRUE" : ""}`;
  return true;
}

export function touch(ev: IcsBlock, now = Date.now()) {
  setProp(ev, "DTSTAMP", utcStamp(now));
  setProp(ev, "LAST-MODIFIED", utcStamp(now));
}

export function bumpSequence(ev: IcsBlock) {
  setProp(ev, "SEQUENCE", String((Number(getProp(ev, "SEQUENCE")?.value) || 0) + 1));
}

/** Adds the zone descriptions the event's times need, and drops ones nothing uses. */
export function finishCalendar(cal: IcsBlock): IcsBlock {
  const used = new Set<string>();
  const walk = (b: IcsBlock) => {
    for (const p of b.props) if (getParam(p, "TZID")) used.add(getParam(p, "TZID"));
    b.blocks.forEach(walk);
  };
  eventBlocks(cal).forEach(walk);
  const zones = cal.blocks.filter((b) => b.name === "VTIMEZONE" && used.has(getProp(b, "TZID")?.value.trim() || ""));
  const known = new Set(zones.map((z) => getProp(z, "TZID")?.value.trim()));
  const main = mainBlock(cal) || eventBlocks(cal)[0];
  const around = (main && readWhen(getProp(main, "DTSTART")?.value || "", "", "UTC")) || null;
  const aroundMs = !around ? Date.now() : around.kind === "utc" ? around.ms : around.wall;
  for (const tz of used) {
    if (known.has(tz) || normalizeTzid(tz) !== tz || tz === "UTC") continue;
    const block = parseIcs(["BEGIN:VCALENDAR", ...vtimezoneLines(tz, aroundMs), "END:VCALENDAR"].join("\n"))!.blocks[0];
    zones.push(block);
  }
  cal.blocks = [...zones, ...cal.blocks.filter((b) => b.name !== "VTIMEZONE")];
  return cal;
}

/** A copy fit to email: the method line, only the given events, and none of our private lines or alarms. */
export function forEmail(cal: IcsBlock, method: "REQUEST" | "CANCEL" | "REPLY", events: IcsBlock[]): IcsBlock {
  const out: IcsBlock = {
    name: "VCALENDAR",
    props: [
      { name: "VERSION", params: "", value: "2.0" },
      { name: "PRODID", params: "", value: "-//Zinq Mail//Calendar//EN" },
      { name: "METHOD", params: "", value: method },
    ],
    blocks: [...cal.blocks.filter((b) => b.name === "VTIMEZONE"), ...events.map(copyBlock)],
  };
  for (const ev of eventBlocks(out)) {
    ev.blocks = [];
    ev.props = ev.props.filter((p) => !p.name.startsWith("X-ZINQ-"));
    setProp(ev, "DTSTAMP", utcStamp(Date.now()));
    if (!getProp(ev, "SEQUENCE")) setProp(ev, "SEQUENCE", "0");
    setProp(ev, "STATUS", method === "CANCEL" ? "CANCELLED" : method === "REQUEST" ? "CONFIRMED" : null);
  }
  return finishCalendar(out);
}
