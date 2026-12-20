import { findTrackerCompany, siteName } from "./tracker-list";

/** One tracking company found in an email. */
export interface TrackerHit {
  company: string;
  /** Open pixels removed. */
  pixels: number;
  /** Tracked links cleaned so the click skips the tracker. */
  links: number;
  /** Tracked links that could not be cleaned; the reader is warned before opening them. */
  flagged: number;
}

export interface PrivacyRewriteResult {
  html: string;
  /** Tracking pixels removed plus tracked links cleaned. */
  blockedTrackers: number;
  /** How many of blockedTrackers were tracked links. */
  cleanedLinks: number;
  /** Tracked links left in place but marked, so the reader is warned first. */
  flaggedLinks: number;
  proxiedImages: number;
  /** Who was tracking, most hits first. */
  trackers: TrackerHit[];
}

/** Marks a link that still goes through a click tracker. Holds the company name. */
export const TRACKED_LINK_ATTR = "data-zq-tracker";

const LINK_TAGS = "Link tracking tags";

// Query parameters that only exist to tell the sender who clicked.
const TRACKING_PARAM_RE =
  /^(?:utm_[a-z_]+|mc_cid|mc_eid|_hsenc|_hsmi|__hssc|__hstc|__hsfp|hsctatracking|mkt_tok|fbclid|gclid|dclid|msclkid|yclid|igshid|oly_anon_id|oly_enc_id|vero_id|vero_conv|ck_subscriber_id|_kx|wickedid|rb_clickid|s_cid|sc_cid|trk|trkcampaign|mbid|ss_source|ss_campaign_id|ss_email_id|_bta_tid|_bta_c|ml_subscriber|ml_subscriber_hash|sb_campaign|sb_list|ref_src|cmpid|elqtrackid|elqtrack|elqaid|elqat|sfmc_id|sfmc_sub|eid|ecid)$/i;

// Redirect wrappers that carry the real destination in a query parameter.
const REDIRECT_WRAPPERS: { host: RegExp; params: string[] }[] = [
  { host: /(?:^|\.)google\.[a-z.]+$/i, params: ["q", "url"] },
  { host: /safelinks\.protection\.outlook\.com$/i, params: ["url"] },
  { host: /^l\.facebook\.com$|^l\.messenger\.com$|^l\.instagram\.com$/i, params: ["u"] },
  { host: /^(?:www\.)?youtube\.com$/i, params: ["q"] },
  { host: /^out\.reddit\.com$/i, params: ["url"] },
  { host: /^(?:www\.)?linkedin\.com$/i, params: ["url"] },
  { host: /^(?:www\.)?bing\.com$/i, params: ["url"] },
];

function parseHttpUrl(value: string): URL | null {
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function stripTrackingParams(url: URL): boolean {
  let changed = false;
  for (const key of Array.from(url.searchParams.keys())) {
    if (TRACKING_PARAM_RE.test(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  return changed;
}

function decodeBase64Url(value: string): string {
  try {
    const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return "";
  }
}

/** Finds the real destination inside a redirect or click-tracker URL, when it is readable. */
function unwrapRedirect(url: URL): URL | null {
  const wrapper = REDIRECT_WRAPPERS.find((w) => w.host.test(url.hostname));
  if (wrapper) {
    for (const name of wrapper.params) {
      const target = parseHttpUrl(url.searchParams.get(name) || "");
      if (target) return target;
    }
  }

  // Amazon SES: https://xyz.awstrack.me/L0/https:%2F%2Fexample.com%2Fpage/1/0100...
  const ses = url.pathname.match(/^\/(?:CL0|L0)\/(https?:[^/]+(?:\/[^/]*?)?)\/\d+\//);
  if (ses) {
    try {
      const target = parseHttpUrl(decodeURIComponent(ses[1]));
      if (target) return target;
    } catch {
      // not readable
    }
  }

  // Substack: https://substack.com/redirect/2/<base64 JSON with "e">.<signature>
  if (/(?:^|\.)substack\.com$/i.test(url.hostname)) {
    const sub = url.pathname.match(/^\/redirect\/(?:\d+\/)?([A-Za-z0-9_-]{8,})/);
    if (sub) {
      try {
        const payload = JSON.parse(decodeBase64Url(sub[1])) as { e?: unknown };
        const target = typeof payload.e === "string" ? parseHttpUrl(payload.e) : null;
        if (target) return target;
      } catch {
        // not readable
      }
    }
  }

  return null;
}

function decodeHtmlAttrEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&#38;/g, "&")
    .replace(/&#x26;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function visibleText(inner: string): string {
  return decodeHtmlAttrEntities(inner.replace(/<[^>]*>/g, ""))
    .replace(/&nbsp;/gi, " ")
    .trim();
}

interface LinkVerdict {
  /** New href, when the link could be cleaned. */
  clean: string | null;
  /** Who was tracking this link, if anyone. */
  company: string | null;
  /** The link still goes through a tracker after cleaning. */
  stillTracked: boolean;
}

/**
 * Click trackers send the reader through their own server first. When the
 * link text is itself a full URL on another site, we link straight to that
 * URL, which is also what the reader expects. Readable redirects are
 * unwrapped, and tracking parameters such as utm_source are removed.
 */
function judgeLink(href: string, inner: string): LinkVerdict {
  const original = parseHttpUrl(href);
  if (!original) return { clean: null, company: null, stillTracked: false };

  let url = new URL(original.toString());
  let company = findTrackerCompany(url, "link");
  let changed = false;

  const text = visibleText(inner);
  const shown = /\s|\u2026|\.\.\.$/.test(text) ? null : parseHttpUrl(text);
  if (shown && siteName(shown.hostname) !== siteName(url.hostname)) {
    company = company || siteName(url.hostname);
    url = shown;
    changed = true;
  }

  for (let i = 0; i < 3; i += 1) {
    const target = unwrapRedirect(url);
    if (!target) break;
    company = company || findTrackerCompany(url, "link");
    url = target;
    changed = true;
  }

  if (stripTrackingParams(url)) {
    changed = true;
    company = company || LINK_TAGS;
  }

  const stillTracked = Boolean(findTrackerCompany(url, "link"));
  return { clean: changed ? url.toString() : null, company, stillTracked };
}

function pixelCompany(tag: string, src: string): string | null {
  const url = parseHttpUrl(src);
  if (!url) return null;

  const known = findTrackerCompany(url, "image");
  if (known) return known;

  if (/\/(?:track|pixel|beacon)\/(?:open|view|pixel)|[?&](?:tracking_id|open_pixel)=|\/open\.(?:gif|png|aspx|php)\b/i.test(src)) {
    return siteName(url.hostname);
  }

  const widthMatch = tag.match(/\bwidth\s*=\s*["']?\s*(\d+)(?:px)?\s*["']?/i);
  const heightMatch = tag.match(/\bheight\s*=\s*["']?\s*(\d+)(?:px)?\s*["']?/i);
  const w = widthMatch ? Number(widthMatch[1]) : null;
  const h = heightMatch ? Number(heightMatch[1]) : null;
  if (w !== null && h !== null && w <= 2 && h <= 2) {
    return siteName(url.hostname);
  }

  const styleMatch = tag.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const style = (styleMatch?.[1] || styleMatch?.[2] || "").toLowerCase();
  if (
    /display\s*:\s*none/.test(style) ||
    /visibility\s*:\s*hidden/.test(style) ||
    (/width\s*:\s*[0-2]px/.test(style) && /height\s*:\s*[0-2]px/.test(style))
  ) {
    return siteName(url.hostname);
  }

  return null;
}

function proxyUrl(src: string): string {
  // Also escape ( ) ' so the result is safe inside an unquoted CSS url().
  const encoded = encodeURIComponent(src).replace(
    /[()'!*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `/api/images/proxy?url=${encoded}`;
}

/**
 * Removes email tracking: open pixels are stripped, tracked links are cleaned
 * (or marked when they can't be), and CSS background images from trackers are
 * dropped. With proxyImages, every remaining external image goes through
 * `/api/images/proxy`, so senders never see the reader's IP or device.
 */
export function rewriteEmailHtmlForPrivacy(
  html: string,
  options: { blockTrackers: boolean; proxyImages: boolean }
): PrivacyRewriteResult {
  const hits = new Map<string, TrackerHit>();
  const hit = (company: string) => {
    let entry = hits.get(company);
    if (!entry) {
      entry = { company, pixels: 0, links: 0, flagged: 0 };
      hits.set(company, entry);
    }
    return entry;
  };

  if (!html) {
    return { html: "", blockedTrackers: 0, cleanedLinks: 0, flaggedLinks: 0, proxiedImages: 0, trackers: [] };
  }

  let pixels = 0;
  let cleanedLinks = 0;
  let flaggedLinks = 0;
  let proxiedImages = 0;

  let out = html;

  if (options.blockTrackers) {
    out = out.replace(/(<a\b[^>]*>)([\s\S]*?)(<\/a\s*>)/gi, (whole, open: string, inner: string, close: string) => {
      const hrefMatch = open.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      if (!hrefMatch) return whole;
      const rawHref = decodeHtmlAttrEntities((hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "").trim());
      const verdict = judgeLink(rawHref, inner);
      let newOpen = open;
      if (verdict.clean) {
        cleanedLinks += 1;
        if (verdict.company) hit(verdict.company).links += 1;
        newOpen = newOpen.replace(/\bhref\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `href="${escapeAttr(verdict.clean)}"`);
      }
      if (verdict.stillTracked) {
        const company = findTrackerCompany(new URL(verdict.clean || rawHref), "link") || "a tracker";
        if (!verdict.clean) {
          flaggedLinks += 1;
          hit(company).flagged += 1;
        }
        newOpen = newOpen.replace(/^<a\b/i, `<a ${TRACKED_LINK_ATTR}="${escapeAttr(company)}"`);
      }
      return newOpen === open ? whole : newOpen + inner + close;
    });
  }

  out = out.replace(/<img\b[^>]*>/gi, (tag) => {
    // srcset would bypass both the proxy and the hidden-image rule.
    let next = tag.replace(/\s\bsrcset\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    const srcMatch = next.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawSrc = decodeHtmlAttrEntities((srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || "").trim());
    if (!rawSrc) return next;

    const normalizedSrc = rawSrc.startsWith("//") ? `https:${rawSrc}` : rawSrc;

    if (options.blockTrackers) {
      const company = pixelCompany(next, normalizedSrc);
      if (company) {
        pixels += 1;
        hit(company).pixels += 1;
        return "";
      }
    }

    if (options.proxyImages && /^https?:\/\//i.test(normalizedSrc)) {
      proxiedImages += 1;
      next = next.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `src="${proxyUrl(normalizedSrc)}"`);
    }
    return next;
  });

  // <picture><source srcset> would also bypass the proxy; the <img> inside is enough.
  out = out.replace(/(<source\b[^>]*?)\s\bsrcset\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "$1");

  // CSS backgrounds: url(...) in style attributes and <style> blocks.
  out = out.replace(
    /url\(\s*(&quot;|["']?)\s*((?:https?:)?\/\/[^"')\s]+?)\s*\1\s*\)/gi,
    (whole, _q: string, rawUrl: string) => {
      const decoded = decodeHtmlAttrEntities(rawUrl);
      const absolute = decoded.startsWith("//") ? `https:${decoded}` : decoded;
      const url = parseHttpUrl(absolute);
      if (!url) return whole;
      if (options.blockTrackers) {
        const company = findTrackerCompany(url, "image");
        if (company) {
          pixels += 1;
          hit(company).pixels += 1;
          return "none";
        }
      }
      if (options.proxyImages) {
        proxiedImages += 1;
        return `url(${proxyUrl(absolute)})`;
      }
      return whole;
    }
  );

  // Old-style <td background="https://...">
  if (options.proxyImages) {
    out = out.replace(
      /(<(?:td|th|table|body|div)\b[^>]*\sbackground\s*=\s*)(?:"(https?:\/\/[^"]*)"|'(https?:\/\/[^']*)')/gi,
      (_whole, prefix: string, a?: string, b?: string) => {
        proxiedImages += 1;
        return `${prefix}"${proxyUrl(decodeHtmlAttrEntities(a || b || ""))}"`;
      }
    );
  }

  const trackers = Array.from(hits.values()).sort(
    (x, y) => y.pixels + y.links + y.flagged - (x.pixels + x.links + x.flagged) || x.company.localeCompare(y.company)
  );

  return {
    html: out,
    blockedTrackers: pixels + cleanedLinks,
    cleanedLinks,
    flaggedLinks,
    proxiedImages,
    trackers,
  };
}

/** Counts per company, for the privacy report. Same rules as the reader view. */
export function analyzeEmailTrackers(html: string): TrackerHit[] {
  return rewriteEmailHtmlForPrivacy(html, { blockTrackers: true, proxyImages: false }).trackers;
}
