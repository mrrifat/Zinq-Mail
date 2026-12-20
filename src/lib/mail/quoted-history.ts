/**
 * Hide the earlier conversation that mail apps paste under a reply
 * ("On ... wrote:", Outlook's "From / Sent / To / Subject" block), the way
 * Gmail and Proton fold it behind a "•••" button.
 *
 * Nothing is removed from the stored email: the reader shows the fresh part
 * first and the whole email when the button is pressed. When the fresh part
 * would be empty (a forward, or a quote with nothing above it) the email is
 * shown whole.
 */

export interface TrimmedBody {
  fresh: string;
  hasQuoted: boolean;
}

const REPLY_LINE = /^\s*On\s.{1,300}\bwrote:\s*$/i;
const ORIGINAL_MESSAGE = /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i;
const UNDERSCORE_RULE = /^\s*_{20,}\s*$/;
const HEADER_FROM = /^\s*\*?From:\*?\s/i;
const HEADER_NEXT = /^\s*\*?(Sent|Date|To|Subject):\*?\s/i;
const FORWARDED = /forwarded message|begin forwarded message/i;

function hasText(s: string): boolean {
  return s.replace(/\s+/g, "").length > 0;
}

function headerBlockAt(lines: string[], i: number): boolean {
  if (!HEADER_FROM.test(lines[i] || "")) return false;
  for (let j = i + 1; j < Math.min(lines.length, i + 5); j += 1) {
    if (HEADER_NEXT.test(lines[j] || "")) return true;
  }
  return false;
}

/** Plain-text emails. */
export function trimQuotedText(text: string): TrimmedBody {
  const whole = { fresh: text || "", hasQuoted: false };
  if (!text) return whole;
  const lines = text.split(/\r?\n/);
  let cut = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (FORWARDED.test(line)) return whole;
    if (REPLY_LINE.test(line)) {
      cut = i;
      break;
    }
    // Gmail wraps a long "On ... <address>\nwrote:" line in two.
    if (/^(.*\s)?wrote:\s*$/i.test(line) && i > 0 && /^\s*On\s/i.test(lines[i - 1])) {
      cut = i - 1;
      break;
    }
    if (ORIGINAL_MESSAGE.test(line)) {
      cut = i;
      break;
    }
    if (UNDERSCORE_RULE.test(line) && headerBlockAt(lines, i + 1)) {
      cut = i;
      break;
    }
    if (headerBlockAt(lines, i) && i > 0 && !hasText(lines[i - 1])) {
      cut = i;
      break;
    }
    // A run of "> " lines that lasts to the end of the email.
    if (/^\s*>/.test(line) && lines.slice(i).every((l) => !hasText(l) || /^\s*>/.test(l))) {
      cut = i;
      break;
    }
  }
  if (cut <= 0) return whole;
  const fresh = lines.slice(0, cut).join("\n").replace(/\s+$/, "");
  if (!hasText(fresh)) return whole;
  return { fresh, hasQuoted: true };
}

/** Elements that mail apps wrap around the earlier conversation. */
const QUOTE_SELECTORS = [
  "#appendonsend", // Outlook (web and new Outlook), before the <hr> and header block
  "#divRplyFwdMsg", // Outlook header block
  "div.gmail_quote_container",
  "div.gmail_quote",
  "blockquote.gmail_quote",
  "div.gmail_attr",
  "div.moz-cite-prefix", // Thunderbird
  "blockquote[type='cite']", // Apple Mail, Thunderbird
  "div.yahoo_quoted",
  "div.protonmail_quote",
  "blockquote.protonmail_quote",
  "div#mail-editor-reference-message-container",
  "div.zmail_extra", // Zoho
];

/** Every node after `node` in document order, inside `root`. */
function removeFrom(node: Node, root: Node): void {
  let current: Node | null = node;
  while (current && current !== root) {
    while (current.nextSibling) current.parentNode?.removeChild(current.nextSibling);
    const parent: Node | null = current.parentNode;
    if (current === node) parent?.removeChild(current);
    current = parent;
  }
}

/** Outlook desktop: a top-bordered <div> or an <hr> followed by "From: ... Sent: ...". */
function findOutlookHeader(doc: Document): Element | null {
  const candidates = Array.from(doc.body.querySelectorAll("div, p, hr"));
  for (const el of candidates) {
    if (el.tagName === "HR") {
      const next = el.nextElementSibling;
      const text = (next?.textContent || "").trim();
      if (HEADER_FROM.test(text) && /(Sent|Date):/i.test(text)) return el;
      continue;
    }
    const style = (el.getAttribute("style") || "").toLowerCase();
    if (!/border-top\s*:\s*solid/.test(style)) continue;
    const text = (el.textContent || "").trim();
    if (HEADER_FROM.test(text) && /(Sent|Date):/i.test(text)) return el;
  }
  return null;
}

/**
 * HTML emails. `parse` turns HTML into a Document (DOMParser in the browser);
 * without it the email is shown whole.
 */
export function trimQuotedHtml(
  html: string,
  parse?: (html: string) => Document
): TrimmedBody {
  const whole = { fresh: html || "", hasQuoted: false };
  if (!html || !parse) return whole;
  let doc: Document;
  try {
    doc = parse(html);
  } catch {
    return whole;
  }
  if (!doc?.body) return whole;
  let marker: Element | null = null;
  for (const sel of QUOTE_SELECTORS) {
    const found = doc.body.querySelector(sel);
    if (
      found &&
      (!marker || marker.compareDocumentPosition(found) & 2 /* PRECEDING */)
    ) {
      marker = found;
    }
  }
  const outlook = findOutlookHeader(doc);
  if (outlook && (!marker || marker.compareDocumentPosition(outlook) & 2)) {
    marker = outlook;
  }
  if (!marker) return whole;
  if (FORWARDED.test((marker.textContent || "").slice(0, 300))) return whole;
  removeFrom(marker, doc.body);
  if (!hasText(doc.body.textContent || "") && !doc.body.querySelector("img")) return whole;
  // Keep <head> styles: the reader lifts them out of a full document.
  return { fresh: doc.documentElement.outerHTML, hasQuoted: true };
}
