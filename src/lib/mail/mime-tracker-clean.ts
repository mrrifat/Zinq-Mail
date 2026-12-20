/**
 * Tracker protection for mail apps (IMAP). Mail apps such as Apple Mail or
 * Outlook load the raw message, so the webmail clean-up never reaches them.
 * This rewrites the HTML parts of a raw message the same way: open pixels are
 * removed and tracked links are cleaned. Everything else (other parts,
 * attachments, headers) is kept byte for byte.
 *
 * Signed or encrypted messages are left alone, because changing them would
 * break their signature.
 */
import { rewriteEmailHtmlForPrivacy } from "./tracker-proxy";

export const TRACKERS_REMOVED_HEADER = "X-Zinq-Trackers-Removed";

interface CleanResult {
  text: string;
  removed: number;
}

function splitEntity(entity: string): { headers: string; sep: string; body: string } | null {
  const m = /\r?\n\r?\n/.exec(entity);
  if (!m) return null;
  return {
    headers: entity.slice(0, m.index),
    sep: m[0],
    body: entity.slice(m.index + m[0].length),
  };
}

function headerValue(headers: string, name: string): string {
  const unfolded = headers.replace(/\r?\n[ \t]+/g, " ");
  const re = new RegExp(`^${name}\\s*:\\s*(.*)$`, "im");
  return re.exec(unfolded)?.[1]?.trim() || "";
}

function param(value: string, name: string): string {
  const m = new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i").exec(value);
  return (m?.[1] ?? m?.[2] ?? "").trim();
}

function decodeQuotedPrintable(body: string): Uint8Array {
  const text = body.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      out.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      out.push(text.charCodeAt(i) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

function decodeBody(body: string, encoding: string): Uint8Array {
  const enc = encoding.toLowerCase();
  if (enc === "base64") return Uint8Array.from(Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g, ""), "base64"));
  if (enc === "quoted-printable") return decodeQuotedPrintable(body);
  return Uint8Array.from(Buffer.from(body, "latin1"));
}

function encodeBase64Lines(bytes: Buffer, eol: string): string {
  const b64 = bytes.toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) lines.push(b64.slice(i, i + 76));
  return lines.join(eol) + eol;
}

function setHeader(headers: string, name: string, value: string, eol: string): string {
  const re = new RegExp(`^${name}\\s*:.*(?:\\r?\\n[ \\t].*)*`, "im");
  if (re.test(headers)) return headers.replace(re, `${name}: ${value}`);
  return `${headers}${eol}${name}: ${value}`;
}

function cleanHtmlEntity(headers: string, sep: string, body: string, contentType: string): CleanResult | null {
  const eol = sep.startsWith("\r\n") ? "\r\n" : "\n";
  const encoding = headerValue(headers, "Content-Transfer-Encoding") || "7bit";
  const charset = param(contentType, "charset") || "utf-8";

  let html: string;
  try {
    html = new TextDecoder(charset, { fatal: false }).decode(decodeBody(body, encoding));
  } catch {
    return null; // unknown charset: leave the part as it is
  }

  const result = rewriteEmailHtmlForPrivacy(html, { blockTrackers: true, proxyImages: false });
  if (result.blockedTrackers === 0) return null;

  let newHeaders = setHeader(headers, "Content-Transfer-Encoding", "base64", eol);
  const newType = /charset\s*=/i.test(contentType)
    ? contentType.replace(/charset\s*=\s*(?:"[^"]*"|[^;\s]+)/i, "charset=utf-8")
    : `${contentType}; charset=utf-8`;
  newHeaders = setHeader(newHeaders, "Content-Type", newType, eol);

  return {
    text: newHeaders + sep + encodeBase64Lines(Buffer.from(result.html, "utf8"), eol),
    removed: result.blockedTrackers,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanEntity(entity: string, depth: number): CleanResult | null {
  if (depth > 8) return null;
  const parts = splitEntity(entity);
  if (!parts) return null;
  const contentType = headerValue(parts.headers, "Content-Type") || "text/plain";
  const type = contentType.split(";")[0].trim().toLowerCase();

  if (type === "text/html") {
    if (/attachment/i.test(headerValue(parts.headers, "Content-Disposition"))) return null;
    return cleanHtmlEntity(parts.headers, parts.sep, parts.body, contentType);
  }

  if (!type.startsWith("multipart/") || type === "multipart/signed" || type === "multipart/encrypted") {
    return null;
  }

  const boundary = param(contentType, "boundary");
  if (!boundary) return null;

  // Split on boundary lines, keeping the delimiters so the rest stays byte-identical.
  const delimiter = new RegExp(`(\\r?\\n|^)(--${escapeRegExp(boundary)}(?:--)?[ \\t]*)(?=\\r?\\n|$)`, "g");
  const pieces = parts.body.split(delimiter);
  // pieces: [preamble, eol, delim, content, eol, delim, content, ...]
  let removed = 0;
  for (let i = 3; i < pieces.length; i += 3) {
    const delim = pieces[i - 1];
    if (delim.trimEnd().endsWith("--")) break; // closing boundary: the rest is epilogue
    const content = pieces[i];
    const lead = /^\r?\n/.exec(content)?.[0] || "";
    const cleaned = cleanEntity(content.slice(lead.length), depth + 1);
    if (cleaned) {
      pieces[i] = lead + cleaned.text;
      removed += cleaned.removed;
    }
  }
  if (removed === 0) return null;
  return { text: parts.headers + parts.sep + pieces.join(""), removed };
}

/**
 * Returns the raw message with trackers removed from its HTML, or the same
 * buffer when there is nothing to clean or the message must not be changed.
 */
export function cleanRawMessageTrackers(raw: Buffer): Buffer {
  if (!raw.length || raw.length > 25 * 1024 * 1024) return raw;
  const text = raw.toString("latin1");
  if (!/content-type\s*:\s*text\/html/i.test(text)) return raw;
  if (/content-type\s*:\s*(?:multipart\/(?:signed|encrypted)|application\/(?:x-)?pkcs7-mime)/i.test(text)) return raw;
  if (/-----BEGIN PGP (?:SIGNED )?MESSAGE-----/.test(text)) return raw;

  let cleaned: CleanResult | null = null;
  try {
    cleaned = cleanEntity(text, 0);
  } catch {
    return raw;
  }
  if (!cleaned) return raw;

  const eol = /\r\n/.test(text.slice(0, 2000)) ? "\r\n" : "\n";
  return Buffer.from(`${TRACKERS_REMOVED_HEADER}: ${cleaned.removed}${eol}${cleaned.text}`, "latin1");
}
