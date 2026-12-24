/**
 * Time zones for the calendar. No server-only imports: the calendar page uses these too.
 *
 * "Wall time" is what a clock on the wall shows, kept as the milliseconds
 * Date.UTC gives for those same numbers. Repeats are worked out in wall time,
 * so a 9:00 meeting stays at 9:00 when the clocks change.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

export function isValidTimezone(tz: string): boolean {
  try {
    formatterFor(tz);
    return Boolean(tz);
  } catch {
    return false;
  }
}

/** The wall time in a zone at a UTC moment. */
export function utcToWall(ms: number, tz: string): number {
  if (tz === "UTC") return ms;
  const n: Record<string, number> = {};
  for (const p of formatterFor(tz).formatToParts(new Date(ms))) n[p.type] = Number(p.value);
  return Date.UTC(n.year, n.month - 1, n.day, n.hour, n.minute, n.second) + (((ms % 1000) + 1000) % 1000);
}

/** Offset of a zone from UTC at a UTC moment, in milliseconds. */
export function tzOffsetMs(tz: string, at: number): number {
  return utcToWall(at, tz) - at;
}

/** The UTC moment of a wall time in a zone. */
export function wallToUtc(wall: number, tz: string): number {
  if (tz === "UTC") return wall;
  const first = wall - tzOffsetMs(tz, wall);
  return wall - tzOffsetMs(tz, first);
}

/** Zone names Outlook and Exchange write, and the standard name for each. */
const WINDOWS_ZONES: Record<string, string> = {
  "afghanistan standard time": "Asia/Kabul",
  "alaskan standard time": "America/Anchorage",
  "arab standard time": "Asia/Riyadh",
  "arabian standard time": "Asia/Dubai",
  "arabic standard time": "Asia/Baghdad",
  "argentina standard time": "America/Argentina/Buenos_Aires",
  "atlantic standard time": "America/Halifax",
  "aus central standard time": "Australia/Darwin",
  "aus eastern standard time": "Australia/Sydney",
  "azerbaijan standard time": "Asia/Baku",
  "bangladesh standard time": "Asia/Dhaka",
  "canada central standard time": "America/Regina",
  "cen. australia standard time": "Australia/Adelaide",
  "central america standard time": "America/Guatemala",
  "central asia standard time": "Asia/Almaty",
  "central europe standard time": "Europe/Budapest",
  "central european standard time": "Europe/Warsaw",
  "central standard time": "America/Chicago",
  "central standard time (mexico)": "America/Mexico_City",
  "china standard time": "Asia/Shanghai",
  "e. africa standard time": "Africa/Nairobi",
  "e. australia standard time": "Australia/Brisbane",
  "e. south america standard time": "America/Sao_Paulo",
  "eastern standard time": "America/New_York",
  "egypt standard time": "Africa/Cairo",
  "fle standard time": "Europe/Kiev",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "gtb standard time": "Europe/Bucharest",
  "hawaiian standard time": "Pacific/Honolulu",
  "india standard time": "Asia/Kolkata",
  "iran standard time": "Asia/Tehran",
  "israel standard time": "Asia/Jerusalem",
  "jordan standard time": "Asia/Amman",
  "korea standard time": "Asia/Seoul",
  "middle east standard time": "Asia/Beirut",
  "morocco standard time": "Africa/Casablanca",
  "mountain standard time": "America/Denver",
  "myanmar standard time": "Asia/Yangon",
  "nepal standard time": "Asia/Kathmandu",
  "new zealand standard time": "Pacific/Auckland",
  "newfoundland standard time": "America/St_Johns",
  "pacific sa standard time": "America/Santiago",
  "pacific standard time": "America/Los_Angeles",
  "pakistan standard time": "Asia/Karachi",
  "romance standard time": "Europe/Paris",
  "russian standard time": "Europe/Moscow",
  "sa pacific standard time": "America/Bogota",
  "sa western standard time": "America/La_Paz",
  "se asia standard time": "Asia/Bangkok",
  "singapore standard time": "Asia/Singapore",
  "south africa standard time": "Africa/Johannesburg",
  "sri lanka standard time": "Asia/Colombo",
  "taipei standard time": "Asia/Taipei",
  "tasmania standard time": "Australia/Hobart",
  "tokyo standard time": "Asia/Tokyo",
  "turkey standard time": "Europe/Istanbul",
  "us eastern standard time": "America/Indianapolis",
  "us mountain standard time": "America/Phoenix",
  "utc": "UTC",
  "venezuela standard time": "America/Caracas",
  "w. australia standard time": "Australia/Perth",
  "w. central africa standard time": "Africa/Lagos",
  "w. europe standard time": "Europe/Berlin",
  "west asia standard time": "Asia/Tashkent",
};

/** A zone name we can calculate with, or "" when the name means nothing to us. */
export function normalizeTzid(raw: string): string {
  const name = raw.trim().replace(/^"|"$/g, "");
  if (!name) return "";
  if (/^(utc|gmt|z)$/i.test(name)) return "UTC";
  const windows = WINDOWS_ZONES[name.toLowerCase()];
  if (windows) return windows;
  if (isValidTimezone(name)) return name;
  // Some apps put a path in front: /freeassociation.sourceforge.net/Europe/Paris
  const tail = /([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_]+)?)$/.exec(name)?.[1] || "";
  return tail && isValidTimezone(tail) ? tail : "";
}

const pad = (n: number, len = 2) => String(n).padStart(len, "0");

function offsetText(ms: number): string {
  const min = Math.round(Math.abs(ms) / 60_000);
  return `${ms < 0 ? "-" : "+"}${pad(Math.floor(min / 60))}${pad(min % 60)}`;
}

/** The VTIMEZONE lines a calendar file needs when its times name a zone. */
export function vtimezoneLines(tz: string, aroundMs: number): string[] {
  const HOUR = 3_600_000;
  const year = new Date(aroundMs).getUTCFullYear();
  const end = Date.UTC(year + 1, 0, 1);
  const changes: Array<{ from: number; to: number; wall: number }> = [];
  let at = Date.UTC(year, 0, 1);
  let before = tzOffsetMs(tz, at);
  for (let next = at + 24 * HOUR; next <= end; next += 24 * HOUR) {
    const after = tzOffsetMs(tz, next);
    if (after !== before) {
      let hour = at;
      while (tzOffsetMs(tz, hour) === before) hour += HOUR / 4;
      changes.push({ from: before, to: after, wall: hour + before });
      before = after;
    }
    at = next;
  }
  const head = ["BEGIN:VTIMEZONE", `TZID:${tz}`];
  if (changes.length !== 2) {
    return [
      ...head,
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      `TZOFFSETFROM:${offsetText(before)}`,
      `TZOFFSETTO:${offsetText(before)}`,
      "END:STANDARD",
      "END:VTIMEZONE",
    ];
  }
  const lines = [...head];
  for (const c of changes) {
    const d = new Date(c.wall);
    const daysInMonth = new Date(Date.UTC(year, d.getUTCMonth() + 1, 0)).getUTCDate();
    const nth = d.getUTCDate() + 7 > daysInMonth ? -1 : Math.ceil(d.getUTCDate() / 7);
    const day = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][d.getUTCDay()];
    const kind = c.to > c.from ? "DAYLIGHT" : "STANDARD";
    lines.push(
      `BEGIN:${kind}`,
      `DTSTART:${year}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`,
      `RRULE:FREQ=YEARLY;BYMONTH=${d.getUTCMonth() + 1};BYDAY=${nth}${day}`,
      `TZOFFSETFROM:${offsetText(c.from)}`,
      `TZOFFSETTO:${offsetText(c.to)}`,
      `END:${kind}`
    );
  }
  lines.push("END:VTIMEZONE");
  return lines;
}
