/** Calendar links for a booked meeting. No server-only imports: the public booking page uses these too. */

const icsStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** A link that opens Google Calendar with the meeting filled in. */
export function googleCalendarUrl(title: string, startIso: string, endIso: string, details: string): string {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${icsStamp(startIso)}/${icsStamp(endIso)}`,
    details,
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** A calendar file (.ics) of the meeting that any calendar app can open. */
export function bookingIcs(
  title: string,
  startIso: string,
  endIso: string,
  details: string,
  /** The same id for every version of one booking, so a moved meeting replaces the old one in the guest's calendar. */
  opts: { uid?: string; sequence?: number; location?: string } = {}
): string {
  const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Zinq Mail//Booking//EN",
    "BEGIN:VEVENT",
    `UID:${opts.uid || `booking-${icsStamp(startIso)}-${Math.abs(hash(title + details))}@zinq.local`}`,
    ...(opts.sequence ? [`SEQUENCE:${opts.sequence}`] : []),
    `DTSTAMP:${icsStamp(new Date().toISOString())}`,
    `DTSTART:${icsStamp(startIso)}`,
    `DTEND:${icsStamp(endIso)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(details)}`,
    ...(opts.location ? [`LOCATION:${esc(opts.location)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
