export interface CalendarEventRecord {
  id: string;
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  start_at: string;
  end_at: string;
  all_day?: number;
}

function toIcsUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "20260101T000000Z";
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function fromIcsDate(raw: string): string {
  const clean = raw.trim();
  // YYYYMMDD
  if (/^\d{8}$/.test(clean)) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}T00:00:00.000Z`;
  }
  // YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
  }
  const dt = new Date(clean);
  return Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString();
}

function escapeIcs(val: string): string {
  return val
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function unescapeIcs(val: string): string {
  return val
    .replace(/\\n/gi, "\n")
    .replace(/\\;/g, ";")
    .replace(/\\,/g, ",")
    .replace(/\\\\/g, "\\");
}

export function eventToIcs(ev: CalendarEventRecord): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Zinq Mail//CalDAV//EN",
    "BEGIN:VEVENT",
    `UID:${ev.uid}`,
    `DTSTAMP:${toIcsUtc(new Date().toISOString())}`,
    `DTSTART:${toIcsUtc(ev.start_at)}`,
    `DTEND:${toIcsUtc(ev.end_at)}`,
    `SUMMARY:${escapeIcs(ev.summary)}`,
  ];
  if (ev.description) lines.push(`DESCRIPTION:${escapeIcs(ev.description)}`);
  if (ev.location) lines.push(`LOCATION:${escapeIcs(ev.location)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
}

export function parseIcsEvent(ics: string): {
  uid: string;
  summary: string;
  description: string;
  location: string;
  start_at: string;
  end_at: string;
} {
  const unfolded = ics.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  let uid = "";
  let summary = "(No title)";
  let description = "";
  let location = "";
  let start_at = new Date().toISOString();
  let end_at = new Date(Date.now() + 3600_000).toISOString();

  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).split(";")[0].toUpperCase();
    const val = unescapeIcs(line.slice(idx + 1).trim());

    if (key === "UID") uid = val;
    else if (key === "SUMMARY") summary = val;
    else if (key === "DESCRIPTION") description = val;
    else if (key === "LOCATION") location = val;
    else if (key === "DTSTART") start_at = fromIcsDate(val);
    else if (key === "DTEND") end_at = fromIcsDate(val);
  }

  return { uid, summary, description, location, start_at, end_at };
}

export type RsvpPartstat = "ACCEPTED" | "TENTATIVE" | "DECLINED";

export interface ParsedIcsInvite {
  uid: string;
  method: string;
  summary: string;
  description: string;
  location: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  organizerEmail: string;
  organizerName: string;
  attendees: Array<{ email: string; name: string; partstat: string }>;
}

function extractParam(header: string, paramName: string): string {
  const parts = header.split(";").slice(1);
  const prefix = `${paramName.toUpperCase()}=`;
  for (const p of parts) {
    if (p.toUpperCase().startsWith(prefix)) {
      return p.slice(prefix.length).replace(/^"|"$/g, "").trim();
    }
  }
  return "";
}

function stripMailto(val: string): string {
  return val.replace(/^mailto:/i, "").trim().toLowerCase();
}

export function parseIcsInvite(ics: string): ParsedIcsInvite {
  const base = parseIcsEvent(ics);
  const unfolded = ics.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  let method = "PUBLISH";
  let organizerEmail = "";
  let organizerName = "";
  let all_day = false;
  const attendees: Array<{ email: string; name: string; partstat: string }> = [];

  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const header = line.slice(0, idx);
    const key = header.split(";")[0].toUpperCase();
    const rawVal = line.slice(idx + 1).trim();

    if (key === "METHOD") {
      method = rawVal.toUpperCase();
    } else if (key === "DTSTART") {
      if (/^\d{8}$/.test(rawVal) || extractParam(header, "VALUE").toUpperCase() === "DATE") {
        all_day = true;
      }
    } else if (key === "ORGANIZER") {
      organizerEmail = stripMailto(rawVal);
      organizerName = extractParam(header, "CN");
    } else if (key === "ATTENDEE") {
      const email = stripMailto(rawVal);
      if (email) {
        attendees.push({
          email,
          name: extractParam(header, "CN"),
          partstat: extractParam(header, "PARTSTAT").toUpperCase() || "NEEDS-ACTION",
        });
      }
    }
  }

  return {
    ...base,
    method,
    all_day,
    organizerEmail,
    organizerName,
    attendees,
  };
}

export function buildIcsReply(input: {
  uid: string;
  summary: string;
  start_at: string;
  end_at: string;
  organizerEmail: string;
  attendeeEmail: string;
  attendeeName?: string;
  partstat: RsvpPartstat;
}): string {
  const cn = input.attendeeName
    ? `;CN=${input.attendeeName.replace(/[";:\r\n]/g, "")}`
    : "";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Zinq Mail//iMIP//EN",
    "METHOD:REPLY",
    "BEGIN:VEVENT",
    `UID:${input.uid}`,
    `DTSTAMP:${toIcsUtc(new Date().toISOString())}`,
    `DTSTART:${toIcsUtc(input.start_at)}`,
    `DTEND:${toIcsUtc(input.end_at)}`,
    `SUMMARY:${escapeIcs(input.summary)}`,
    `ORGANIZER:mailto:${input.organizerEmail}`,
    `ATTENDEE;PARTSTAT=${input.partstat}${cn}:mailto:${input.attendeeEmail}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}

/** Parse one or more VEVENT blocks from an .ics calendar file. */
export function parseIcsEvents(ics: string): Array<{
  uid: string;
  summary: string;
  description: string;
  location: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
}> {
  const blocks = ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/gi) || [];
  return blocks.map((block) => {
    const parsed = parseIcsEvent(block);
    const all_day = /DTSTART;VALUE=DATE:/i.test(block) || /DTSTART:\d{8}\b/.test(block);
    return { ...parsed, all_day };
  });
}

/** Serialize a list of events into a single multi-event .ics calendar file. */
export function eventsToIcs(events: CalendarEventRecord[]): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Zinq Mail//Calendar//EN",
  ];
  for (const ev of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${ev.uid}`,
      `DTSTAMP:${toIcsUtc(new Date().toISOString())}`,
      `DTSTART:${toIcsUtc(ev.start_at)}`,
      `DTEND:${toIcsUtc(ev.end_at)}`,
      `SUMMARY:${escapeIcs(ev.summary)}`
    );
    if (ev.description) lines.push(`DESCRIPTION:${escapeIcs(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${escapeIcs(ev.location)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
