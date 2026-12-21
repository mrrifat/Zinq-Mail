/**
 * Quoted text for replies and forwards, and the HTML made from the plain-text
 * compose body. Kept free of React so it can be tested.
 */

import { sanitizeEmailHtml } from "../sanitize-html";

export type QuoteSource = {
  fromName?: string | null;
  fromEmail: string;
  toEmails?: string[];
  subject?: string;
  textBody?: string | null;
  htmlBody?: string | null;
  /** Date already formatted for the reader. */
  dateText: string;
};

export const FORWARD_MARKER = "---------- Forwarded message ----------";
const TRACKING_PARAM = /^(utm_[a-z_]+|mc_[a-z]+|fbclid|gclid|msclkid|_hsenc|_hsmi|mkt_tok|ck_subscriber_id)$/i;
const MAX_QUOTE_CHARS = 20000;

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) || 32))
    .replace(/&amp;/gi, "&");
}

function htmlToPlain(html: string): string {
  return decodeEntities(
    html
      .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|table)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  );
}

/** Drops tracking parameters so quoted links stay short and readable. */
export function stripTrackingParams(url: string): string {
  const hashAt = url.indexOf("#");
  const hash = hashAt === -1 ? "" : url.slice(hashAt);
  const main = hashAt === -1 ? url : url.slice(0, hashAt);
  const qAt = main.indexOf("?");
  if (qAt === -1) return url;
  const kept = main
    .slice(qAt + 1)
    .split("&")
    .filter((p) => p && !TRACKING_PARAM.test(p.split("=")[0]));
  return main.slice(0, qAt) + (kept.length ? `?${kept.join("&")}` : "") + hash;
}

/** The earlier email as tidy plain text: no invisible padding, short links, no long gaps. */
export function cleanQuotedText(source: Pick<QuoteSource, "textBody" | "htmlBody">): string {
  let text = (source.textBody || "").trim() ? source.textBody || "" : htmlToPlain(source.htmlBody || "");
  text = text
    .replace(/\r\n?/g, "\n")
    // Invisible characters newsletters use to pad the preview line.
    .replace(/[\u200B-\u200F\u2060\uFEFF\u00AD\u034F\u061C]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/https?:\/\/[^\s<>()]+/g, (u) => stripTrackingParams(u))
    // "Label\n( https://link )" becomes "Label (https://link)".
    .replace(/\n?[ \t]*\([ \t]*(https?:\/\/[^\s()]+)[ \t]*\)/g, " ($1)")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length > MAX_QUOTE_CHARS) text = `${text.slice(0, MAX_QUOTE_CHARS).trimEnd()}\n[...]`;
  return text;
}

function sender(source: QuoteSource): string {
  const name = (source.fromName || "").trim();
  return name && name.toLowerCase() !== source.fromEmail.toLowerCase() ? `${name} <${source.fromEmail}>` : source.fromEmail;
}

/** Body for a reply: room to type, then "On <date>, <sender> wrote:" and the email with "> " on each line. */
export function buildReplyBody(source: QuoteSource): string {
  const quoted = cleanQuotedText(source)
    .split("\n")
    .map((l) => (l ? (l.startsWith(">") ? `>${l}` : `> ${l}`) : ">"))
    .join("\n");
  return `\n\nOn ${source.dateText}, ${sender(source)} wrote:\n${quoted}`;
}

/** Body for a forward: room to type, then the original email under a header block. */
export function buildForwardBody(source: QuoteSource): string {
  const head = [
    FORWARD_MARKER,
    `From: ${sender(source)}`,
    `Date: ${source.dateText}`,
    `Subject: ${source.subject || "(No subject)"}`,
    ...(source.toEmails?.length ? [`To: ${source.toEmails.join(", ")}`] : []),
  ].join("\n");
  return `\n\n${head}\n\n${cleanQuotedText(source)}`;
}

/** The earlier email's own HTML for a forward: body content only, with scripts and handlers removed. */
function forwardedContentHtml(html: string): string {
  const body = /<body\b[^>]*>([\s\S]*?)(?:<\/body>|$)/i.exec(html);
  const inner = (body ? body[1] : html)
    .replace(/<(head|title)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?(html|body|!doctype)\b[^>]*>/gi, "");
  return sanitizeEmailHtml(inner);
}

/**
 * HTML of the forwarded part: the header block, then the earlier email as it
 * looked (layout, links and images kept), so the recipient reads the original
 * and not a flattened text copy.
 */
export function buildForwardHtml(source: QuoteSource): string {
  const name = (source.fromName || "").trim();
  const from =
    name && name.toLowerCase() !== source.fromEmail.toLowerCase()
      ? `<strong>${escapeHtml(name)}</strong> &lt;${escapeHtml(source.fromEmail)}&gt;`
      : escapeHtml(source.fromEmail);
  const rows = [
    `From: ${from}`,
    `Date: ${escapeHtml(source.dateText)}`,
    `Subject: ${escapeHtml(source.subject || "(No subject)")}`,
    ...(source.toEmails?.length ? [`To: ${escapeHtml(source.toEmails.join(", "))}`] : []),
  ];
  const original = (source.htmlBody || "").trim()
    ? forwardedContentHtml(source.htmlBody || "")
    : cleanQuotedText(source)
        .split("\n")
        .map((l) => inlineHtml(l, false))
        .join("<br/>");
  return (
    `<div class="zinq_forward" style="margin-top:16px">` +
    `<div style="color:#4b5563">${escapeHtml(FORWARD_MARKER)}<br/>${rows.join("<br/>")}</div><br/>` +
    `<div>${original}</div></div>`
  );
}

/** HTML for a reply's quote: "On ..., X wrote:" and the original email's HTML, quoted. */
export function buildReplyHtml(source: QuoteSource): string {
  const original = (source.htmlBody || "").trim()
    ? forwardedContentHtml(source.htmlBody || "")
    : cleanQuotedText(source)
        .split("\n")
        .map((l) => inlineHtml(l, false))
        .join("<br/>");
  return (
    `<div class="zinq_quote" style="margin-top:16px">` +
    `<div style="color:#4b5563">On ${escapeHtml(source.dateText)}, ${escapeHtml(sender(source))} wrote:</div>` +
    `<blockquote style="${QUOTE_STYLE}">${original}</blockquote></div>`
  );
}

/**
 * The HTML to send for a forward. The body is what the person typed followed
 * by the plain-text forward block; while that block is still untouched it is
 * sent as the original email's HTML. If they edited it, their edit is sent.
 */
export function composeForwardHtml(
  body: string,
  forward: { quotedText: string; html: string },
  designed?: { text: string; html: string }
): string | null {
  if (!forward.quotedText || !forward.html || !body.endsWith(forward.quotedText)) return null;
  const own = body.slice(0, body.length - forward.quotedText.length).replace(/\n+$/, "");
  return `${own ? composeTextToHtml(own, designed) : ""}${forward.html}`;
}

function sigBlock(sig: string): string {
  return sig ? `\n\n--\n${sig}` : "";
}

const REPLY_HEADER = /(^|\n)On [^\n]{1,300} wrote:\n/;

/** Where the quoted earlier email starts in a compose body, or -1. Also knows the older "--- On" style. */
export function quoteStart(body: string): number {
  const found = [body.indexOf(FORWARD_MARKER), body.indexOf("--- On ")];
  const m = REPLY_HEADER.exec(body);
  if (m) found.push(m.index + m[1].length);
  const hits = found.filter((i) => i !== -1);
  return hits.length ? Math.min(...hits) : -1;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/g;

function anchor(url: string, label: string): string {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function emphasis(s: string): string {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?:;])/g, "$1<em>$2</em>");
}

/** One line of compose text as HTML. Links are made first so underscores inside them are never read as italics. */
function inlineHtml(line: string, format: boolean): string {
  const text = (s: string) => (format ? emphasis(s) : escapeHtml(s));
  let out = "";
  let last = 0;
  for (const m of line.matchAll(LINK)) {
    const at = m.index ?? 0;
    out += text(line.slice(last, at));
    if (m[2]) {
      out += anchor(m[2], text(m[1]));
    } else {
      const trail = /[.,!?;:)\]]+$/.exec(m[3])?.[0] || "";
      const url = trail ? m[3].slice(0, -trail.length) : m[3];
      out += anchor(url, escapeHtml(url)) + escapeHtml(trail);
    }
    last = at + m[0].length;
  }
  return out + text(line.slice(last));
}

const QUOTE_STYLE = "margin:8px 0 0;padding:0 0 0 12px;border-left:2px solid #d1d5db;color:#4b5563";

/**
 * HTML for sending: typed text keeps bold, italic and links; lines starting
 * with ">" become a quote block. When the body still holds the designed
 * signature's plain text untouched, that part is sent as the designed HTML.
 */
export function composeTextToHtml(body: string, designed?: { text: string; html: string }): string {
  if (designed?.text && designed.html) {
    const marker = sigBlock(designed.text);
    const at = body.indexOf(marker);
    const q = quoteStart(body);
    const after = at === -1 ? "" : body.slice(at + marker.length);
    if (at !== -1 && (q === -1 || at < q) && (after === "" || after.startsWith("\n\n"))) {
      const rest = after.replace(/^\n\n/, "");
      return `${plainToHtml(body.slice(0, at))}${designed.html}${rest ? `<br/>${plainToHtml(rest)}` : ""}`;
    }
  }
  return plainToHtml(body);
}

function plainToHtml(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const parts: string[] = [];
  let quote: string[] | null = null;
  const flush = () => {
    if (quote) parts.push(`<blockquote style="${QUOTE_STYLE}">${composeQuoteHtml(quote)}</blockquote>`);
    quote = null;
  };
  for (const line of lines) {
    if (line.startsWith(">")) {
      (quote ||= []).push(line.replace(/^> ?/, ""));
    } else {
      const wasQuote = quote !== null;
      flush();
      // The quote block already ends its own line.
      if (parts.length && !wasQuote) parts.push("<br/>");
      parts.push(inlineHtml(line, true));
    }
  }
  flush();
  return parts.join("");
}

function composeQuoteHtml(lines: string[]): string {
  const parts: string[] = [];
  let nested: string[] | null = null;
  const flush = () => {
    if (nested) parts.push(`<blockquote style="${QUOTE_STYLE}">${composeQuoteHtml(nested)}</blockquote>`);
    nested = null;
  };
  for (const line of lines) {
    if (line.startsWith(">")) {
      (nested ||= []).push(line.replace(/^> ?/, ""));
    } else {
      const wasNested = nested !== null;
      flush();
      if (parts.length && !wasNested) parts.push("<br/>");
      parts.push(inlineHtml(line, false));
    }
  }
  flush();
  return parts.join("");
}


/** First compose body: the signature, then the quoted earlier email when replying or forwarding. */
/**
 * Takes a designed signature out of the text the person edits, so the compose
 * window can show it as it will look instead. `restore` puts it back where it
 * was: after what they wrote and above any quoted email. Null when the
 * signature is not in the body untouched (then it goes out as plain text).
 */
export function hideSignature(
  body: string,
  sig: string
): { shown: string; restore: (shown: string) => string } | null {
  if (!sig) return null;
  const marker = sigBlock(sig);
  const at = body.indexOf(marker);
  const q = quoteStart(body);
  const after = at === -1 ? "" : body.slice(at + marker.length);
  if (at === -1 || (q !== -1 && at > q) || (after !== "" && !after.startsWith("\n\n"))) return null;
  const shown = body.slice(0, at) + after;
  const restore = (next: string) => {
    if (after === "") return next.replace(/\n+$/, "") + marker;
    const nq = quoteStart(next);
    if (nq === -1) return next.replace(/\n+$/, "") + marker;
    let cut = nq;
    while (cut > 0 && next[cut - 1] === "\n") cut--;
    return `${next.slice(0, cut)}${marker}\n\n${next.slice(nq)}`;
  };
  return { shown, restore };
}

export function initialComposeBody(signature: string, quotedText?: string): string {
  return `${sigBlock(signature)}${quotedText || ""}`;
}

/**
 * Replaces the signature the compose window put in with another one (or none),
 * leaving what the person typed and the quoted email alone. A signature sits
 * at the end of a new email and above the quote in a reply.
 */
export function swapSignature(body: string, prev: string, next: string): string {
  const q = quoteStart(body);
  if (prev) {
    const marker = sigBlock(prev);
    const i = body.indexOf(marker);
    if (i === -1 || (q !== -1 && i > q)) return body;
    const after = body.slice(i + marker.length);
    if (after !== "" && !after.startsWith("\n\n")) return body;
    return body.slice(0, i) + sigBlock(next) + after;
  }
  if (!next || body.includes("\n--\n")) return body;
  if (q === -1) return body + sigBlock(next);
  let cut = q;
  while (cut > 0 && body[cut - 1] === "\n") cut--;
  return `${body.slice(0, cut)}${sigBlock(next)}\n\n${body.slice(q)}`;
}

export type SignatureChoice = {
  /** Signatures saved in Settings. */
  signatures: Array<{ id: string; content: string }>;
  defaultNewSignatureId: string;
  defaultReplySignatureId: string;
  /** The "add my signature when I reply or forward" setting. */
  signatureOnReply: boolean;
  /** The single signature from before Settings had a list. */
  legacySignature: string;
};

/** The person's own signature for a new email or a reply, before per-address and shared-inbox ones. */
export function pickSignature(choice: SignatureChoice, isReply: boolean): string {
  if (isReply && !choice.signatureOnReply) return "";
  const byId = (id: string) => choice.signatures.find((s) => s.id === id)?.content.trim() || "";
  if (choice.signatures.length === 0) return choice.legacySignature.trim();
  if (isReply && choice.defaultReplySignatureId) return byId(choice.defaultReplySignatureId);
  return byId(choice.defaultNewSignatureId);
}

/** A picture placed inside the message text: `![name](zinq-img:N)`. */
const INLINE_IMAGE = /!\[([^\]\n]*)\]\(zinq-img:(\d+)\)/g;

export function inlineImageToken(name: string, n: number): string {
  return `![${name.replace(/[\]\n]/g, " ")}](zinq-img:${n})`;
}

/** Turns picture tokens in composed HTML into real pictures (data URLs; sent as embedded images). */
export function applyInlineImagesHtml(html: string, images: Map<number, { contentType: string; contentBase64: string }>): string {
  return html.replace(INLINE_IMAGE, (whole, alt: string, n: string) => {
    const img = images.get(Number(n));
    if (!img || !/^image\/(png|jpe?g|gif|webp)$/i.test(img.contentType)) return "";
    return `<img data-zinq-img="${n}" src="data:${img.contentType};base64,${img.contentBase64}" alt="${alt}" style="max-width:100%;height:auto" />`;
  });
}

/** The plain-text part shows a short note where each picture sits. */
export function inlineImagesAsText(body: string): string {
  return body.replace(INLINE_IMAGE, (_w, alt: string) => `[image: ${alt || "picture"}]`);
}

type InlineImage = { contentType: string; contentBase64: string };
const INLINE_DRAFT_FILE = /^zinq-inline-(\d+)\.(png|jpe?g|gif|webp)$/i;

/** Pictures inside a draft are kept as draft files named zinq-inline-N.ext (only those still in the text). */
export function inlineImagesToDraftFiles(
  body: string,
  images: Map<number, InlineImage>
): Array<{ filename: string; contentType: string; size: number; contentBase64: string }> {
  const used = new Set([...body.matchAll(INLINE_IMAGE)].map((m) => Number(m[2])));
  return [...images]
    .filter(([n]) => used.has(n))
    .map(([n, img]) => ({
      filename: `zinq-inline-${n}.${(img.contentType.split("/")[1] || "png").replace("jpeg", "jpg")}`,
      contentType: img.contentType,
      size: Math.floor((img.contentBase64.length * 3) / 4),
      contentBase64: img.contentBase64,
    }));
}

/** Splits a reopened draft's files into normal files and its in-text pictures. */
export function splitDraftFiles<T extends { filename: string; contentType: string; contentBase64: string }>(
  files: T[]
): { files: T[]; images: Map<number, InlineImage> } {
  const images = new Map<number, InlineImage>();
  const rest: T[] = [];
  for (const f of files) {
    const m = INLINE_DRAFT_FILE.exec(f.filename);
    if (m && /^image\//i.test(f.contentType) && f.contentBase64) {
      images.set(Number(m[1]), { contentType: f.contentType, contentBase64: f.contentBase64 });
    } else rest.push(f);
  }
  return { files: rest, images };
}
