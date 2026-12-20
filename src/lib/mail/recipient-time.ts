/**
 * "Send in their morning": a recipient's UTC offset, read from the Date
 * header of the latest mail they sent the person (mail apps write the
 * sender's local offset there, like "+0600").
 */

/** Offset in minutes from a raw message's Date header, or null. */
export function offsetFromRawHeaders(raw: string): number | null {
  const headerEnd = raw.search(/\r?\n\r?\n/);
  const head = headerEnd >= 0 ? raw.slice(0, headerEnd) : raw.slice(0, 16384);
  const match = head.match(/^Date:[^\r\n]*?([+-])(\d{2})(\d{2})\b/im);
  if (!match) return null;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  if (minutes > 14 * 60) return null;
  // "-0000" means the time zone is unknown (RFC 5322); "+0000" is real UTC
  // but usually a server, not a person, so treat both as unknown.
  if (minutes === 0) return null;
  return match[1] === "-" ? -minutes : minutes;
}

/** The next time it is `hour`:00 for someone at `offsetMinutes` from UTC. */
export function nextHourAtOffset(offsetMinutes: number, hour: number, now: Date = new Date()): Date {
  const theirNow = new Date(now.getTime() + offsetMinutes * 60_000);
  const target = new Date(
    Date.UTC(theirNow.getUTCFullYear(), theirNow.getUTCMonth(), theirNow.getUTCDate(), hour, 0, 0, 0)
  );
  // If that hour already passed today for them (or is under 10 minutes away), use tomorrow.
  if (target.getTime() - theirNow.getTime() < 10 * 60_000) target.setUTCDate(target.getUTCDate() + 1);
  return new Date(target.getTime() - offsetMinutes * 60_000);
}

/** "UTC+6" / "UTC-4:30". */
export function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

/** Clock time for someone at that offset, e.g. "3:05 AM". */
export function clockAtOffset(date: Date, offsetMinutes: number, hour12 = true): string {
  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  return shifted.toLocaleTimeString(hour12 ? "en-US" : "en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12,
    timeZone: "UTC",
  });
}

/** True when it is between 9 PM and 7 AM for them: a good moment to offer scheduling. */
export function isNightAt(offsetMinutes: number, now: Date = new Date()): boolean {
  const h = new Date(now.getTime() + offsetMinutes * 60_000).getUTCHours();
  return h >= 21 || h < 7;
}
