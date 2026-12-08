/**
 * Pure email text cleaning and calendar event detection helpers.
 * Safe for both client components and server modules.
 */

const MONTHS: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const EVENT_CUE_RE =
  /\b(meet(?:ing)?|call|sync|appointment|interview|flight|dinner|lunch|breakfast|coffee|demo|webinar|workshop|conference|session|zoom|teams|google meet|hangout|calendar|schedule|reschedule|rsvp|invite|invitation|standup|1:1|catch\s*up|reservation|booking|event|party|drinks)\b/i;

export interface DetectedEvent {
  summary: string;
  startAt: Date;
  endAt: Date;
}

/**
 * Remove quoted reply threads, forwarded message blocks, and email signatures
 * from plain-text email bodies so heuristics only inspect fresh content.
 */
export function stripQuotedReplies(text: string): string {
  if (!text) return "";

  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const kept: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Standard reply/forward dividers & RFC 3676 signature delimiter
    if (
      /^-{2,}\s*(?:Original Message|Forwarded message|Reply Message)\s*-{2,}$/i.test(trimmed) ||
      /^_{5,}$/.test(trimmed) ||
      /^--\s*$/.test(line)
    ) {
      break;
    }

    // Gmail / Apple Mail / Thunderbird attribution ("On <date> ... wrote:")
    // Handle both single-line and 2-3 line wrapped attributions.
    if (/^On\s+.+/i.test(trimmed)) {
      const lookahead = [trimmed, lines[i + 1]?.trim() || "", lines[i + 2]?.trim() || ""];
      if (/\bwrote:\s*$/i.test(trimmed)) {
        break;
      }
      if (
        (/\b(?:19|20)\d{2}\b/.test(trimmed) || /\b(?:am|pm)\b/i.test(trimmed)) &&
        (/\bwrote:\s*$/i.test(lookahead[1]) || /\bwrote:\s*$/i.test(lookahead[2]))
      ) {
        break;
      }
    }

    // Outlook-style forwarded/replied header block ("From: ... \n Sent:/Date:")
    if (
      /^From:\s+.+/i.test(trimmed) &&
      (/^(?:Sent|Date|Subject|To):\s+/i.test((lines[i + 1] || "").trim()) ||
        /^(?:Sent|Date|Subject|To):\s+/i.test((lines[i + 2] || "").trim()))
    ) {
      break;
    }

    // Skip individual quoted lines
    if (/^>/.test(trimmed)) {
      continue;
    }

    kept.push(line);
  }

  return kept
    .join("\n")
    // Belt-and-suspenders: remove inline "On ... wrote:" if lines were flattened
    .replace(/\bOn\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[\s\S]{0,160}?\bwrote:[\s\S]*$/i, "")
    .trim();
}

/**
 * Convert HTML to plain text while stripping quoted blocks and preserving line breaks.
 */
export function htmlToPlainText(html: string): string {
  if (!html) return "";

  let cleaned = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ");

  // Strip innermost blockquotes repeatedly to handle nested quotes
  let prev = "";
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(/<blockquote\b[^>]*>(?:(?!<blockquote\b)[\s\S])*?<\/blockquote>/gi, "\n");
  }

  // Strip Gmail's explicit quote wrapper if present
  cleaned = cleaned.replace(/<div\b[^>]*class=["'][^"']*\bgmail_quote\b[^"']*["'][^>]*>[\s\S]*$/gi, "\n");

  return cleaned
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extract the fresh (non-quoted) plain-text body from textBody / htmlBody.
 */
export function extractFreshPlainText(textBody?: string, htmlBody?: string): string {
  const raw = textBody?.trim() ? textBody : htmlToPlainText(htmlBody || "");
  return stripQuotedReplies(raw);
}

function parseTimeParts(hourStr: string, minStr?: string, ampm?: string): { h: number; m: number } | null {
  let h = Number(hourStr);
  const m = minStr ? Number(minStr) : 0;
  if (Number.isNaN(h) || Number.isNaN(m) || m < 0 || m > 59) return null;
  if (ampm) {
    const lower = ampm.toLowerCase();
    if (h < 1 || h > 12) return null;
    if (lower === "pm" && h < 12) h += 12;
    if (lower === "am" && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return { h, m };
}

function buildValidatedDate(year: number, monthIndex: number, day: number, h: number, m: number): Date | null {
  const d = new Date(year, monthIndex, day, h, m);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== monthIndex ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

function parseReferenceDate(refIso: string): Date {
  const trimmed = (refIso || "").trim();
  if (!trimmed) return new Date();
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const ref = new Date(hasTz ? trimmed : `${trimmed}Z`);
  return Number.isNaN(ref.getTime()) ? new Date() : ref;
}

/**
 * Detect an upcoming calendar event from an email's subject and fresh body.
 * Ignores quoted replies, non-event timestamps (without event cues), and past dates.
 */
export function detectEventFromEmail(
  subject: string,
  textBody: string,
  htmlBody: string,
  refIso: string
): DetectedEvent | null {
  const base = parseReferenceDate(refIso);
  const freshBody = extractFreshPlainText(textBody, htmlBody);
  // Strip URLs so query parameters/timestamps don't trigger date or cue matches
  const corpus = `${subject}\n${freshBody}`
    .replace(/https?:\/\/\S+/gi, " ")
    .slice(0, 3000);

  if (!EVENT_CUE_RE.test(corpus)) {
    return null;
  }

  const summary =
    subject.replace(/^(?:\s*(?:re|fwd?)(?:\[\d+\])?:\s*)+/i, "").trim() ||
    "Calendar Event";
  const minAllowedMs = base.getTime() - 5 * 60_000;

  // 1. ISO date + time: 2026-12-15 at 14:30, 2026-12-15 2:30 PM, or 2026-12-15 at 2
  const isoMatch = corpus.match(
    /\b(20\d{2})-(\d{2})-(\d{2})[\s,]+(?:(at)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i
  );
  if (isoMatch && (isoMatch[4] || isoMatch[6] || isoMatch[7])) {
    const t = parseTimeParts(isoMatch[5], isoMatch[6], isoMatch[7]);
    if (t) {
      const startAt = buildValidatedDate(
        Number(isoMatch[1]),
        Number(isoMatch[2]) - 1,
        Number(isoMatch[3]),
        t.h,
        t.m
      );
      if (startAt && startAt.getTime() >= minAllowedMs) {
        return { summary, startAt, endAt: new Date(startAt.getTime() + 3600_000) };
      }
    }
  }

  // 2. Month Day(, Year) + time: Dec 15, 2026 at 3:00 PM / January 8 at 10am
  const monthMatch = corpus.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?(?:[\s,]+(?:at|@)?\s*)(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
  );
  if (monthMatch) {
    const month = MONTHS[monthMatch[1].toLowerCase()];
    const day = Number(monthMatch[2]);
    const hasExplicitYear = Boolean(monthMatch[3]);
    let year = hasExplicitYear ? Number(monthMatch[3]) : base.getFullYear();
    const t = parseTimeParts(monthMatch[4], monthMatch[5], monthMatch[6]);
    if (month !== undefined && day >= 1 && day <= 31 && t) {
      let startAt = buildValidatedDate(year, month, day, t.h, t.m);
      // If year was omitted and the date is more than 7 days in the past (e.g. Dec -> Jan), roll to next year
      if (startAt && !hasExplicitYear && startAt.getTime() < base.getTime() - 7 * 86_400_000) {
        year += 1;
        startAt = buildValidatedDate(year, month, day, t.h, t.m);
      }
      if (startAt && startAt.getTime() >= minAllowedMs) {
        return { summary, startAt, endAt: new Date(startAt.getTime() + 3600_000) };
      }
    }
  }

  // 3. Relative day ("tomorrow" / "today" / weekday) + time
  const relMatch = corpus.match(
    /\b(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+(?:at\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
  );
  if (relMatch) {
    const word = relMatch[1].toLowerCase();
    const t = parseTimeParts(relMatch[2], relMatch[3], relMatch[4]);
    if (t) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), t.h, t.m);
      if (word === "tomorrow") {
        d.setDate(d.getDate() + 1);
      } else if (word !== "today" && WEEKDAYS[word] !== undefined) {
        const diff = (WEEKDAYS[word] - d.getDay() + 7) % 7 || 7;
        d.setDate(d.getDate() + diff);
      }
      if (d.getTime() >= minAllowedMs) {
        return { summary, startAt: d, endAt: new Date(d.getTime() + 3600_000) };
      }
    }
  }

  return null;
}
