/**
 * Find the sign-in or verification code in an email ("596647 is your Whop
 * sign-in code"), so the reader can show it big with a Copy button, as
 * Gmail does. Runs on the email already in the browser; nothing is sent.
 */

const CODE_WORDS =
  /\b(code|passcode|otp|one[- ]time|verification|verify|2fa|two[- ]factor|sign[- ]?in|log[- ]?in|security pin|pin)\b/i;
const STRONG_CODE_WORDS = /\b(code|passcode|otp|one[- ]time password|security pin|pin)\b/i;

/** A code in the body only counts when the email is about signing in. */
const SIGN_IN_CONTEXT =
  /\b(verification|verify|one[- ]time|sign[- ]?in|log[- ]?in|expires?|2fa|two[- ]factor|authenticat\w*|confirm your)\b/i;
/** Discount codes are not sign-in codes. */
const PROMO_WORDS = /\b(promo|discount|coupon|voucher|gift card)\b|\d+\s?% off/i;

/**
 * 4 to 8 digits, also written "123 456" or "123-456"; 6 to 8 capitals and
 * digits; or two groups of capitals and digits joined by a dash ("FQGPY-6ZYQY").
 */
const CODE_BODY =
  "\\d{3}[ -]\\d{3}|\\d{4,8}|(?=[A-Z0-9-]*\\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{4,6}-[A-Z0-9]{4,6}|(?=[A-Z0-9]*\\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8}";
const CANDIDATE = new RegExp(`(?<![\\w#$€£.,:/-])(${CODE_BODY})(?![\\w%.,:/-]|\\.\\d)`, "g");
const CODE_LINE = new RegExp(`^(${CODE_BODY})$`);
const INLINE_CODE = new RegExp(
  // Case-sensitive on purpose: a code in letters is written in capitals.
  `\\b(?:[Cc]ode|[Pp]asscode|OTP|otp|PIN|pin)\\b(?:\\s+is)?\\s*[:-]?\\s*(${CODE_BODY})(?![\\w%])`
);

function looksLikeYear(code: string): boolean {
  return /^(19|20)\d{2}$/.test(code);
}

/** "123 456" becomes "123456"; a letter code keeps its dash, as the site shows it. */
function clean(code: string): string {
  return /[A-Z]/.test(code) ? code : code.replace(/[ -]/g, "");
}

function firstCandidate(text: string): string | null {
  for (const m of text.matchAll(CANDIDATE)) {
    const code = clean(m[1]);
    if (looksLikeYear(code)) continue;
    return code;
  }
  return null;
}

function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|td|h\d|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/[ \t]+/g, " ");
}

export function findOneTimeCode(input: {
  subject?: string;
  textBody?: string;
  htmlBody?: string;
}): string | null {
  const subject = input.subject || "";
  const body = (input.textBody || htmlToText(input.htmlBody || "")).slice(0, 4000);
  const head = body.slice(0, 1500);
  if (PROMO_WORDS.test(subject) || PROMO_WORDS.test(head)) return null;
  if (
    !CODE_WORDS.test(subject) &&
    !(STRONG_CODE_WORDS.test(head) && SIGN_IN_CONTEXT.test(head))
  ) {
    return null;
  }

  // "596647 is your sign-in code" / "Your code: 596647"
  if (STRONG_CODE_WORDS.test(subject)) {
    const fromSubject = firstCandidate(subject);
    if (fromSubject) return fromSubject;
  }

  const lines = body.split(/\r?\n/).map((l) => l.trim());
  // A line that holds only the code, near a line that talks about a code.
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || line.length > 13) continue;
    const m = line.match(CODE_LINE);
    if (!m || looksLikeYear(clean(m[1]))) continue;
    const near = lines.slice(Math.max(0, i - 4), i + 3).join(" ");
    if (STRONG_CODE_WORDS.test(near) || CODE_WORDS.test(subject)) return clean(m[1]);
  }

  // "Your verification code is 276957" / "code: 276957"
  const inline = body.match(INLINE_CODE);
  if (inline && !looksLikeYear(clean(inline[1]))) return clean(inline[1]);
  const before = body.match(/(?<![\w#$])(\d{4,8})\s+is\s+your\b[^.\n]{0,40}\b(?:code|passcode|otp|pin)\b/i);
  if (before) return before[1];
  return null;
}
