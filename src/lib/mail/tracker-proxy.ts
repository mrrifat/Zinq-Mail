export interface PrivacyRewriteResult {
  html: string;
  blockedTrackers: number;
  proxiedImages: number;
}

const KNOWN_TRACKER_PATTERNS: RegExp[] = [
  /mailtrack\.io/i,
  /sendgrid\.net\/wf\/open/i,
  /mandrillapp\.com\/track\/open/i,
  /list-manage\.com\/track\/open/i,
  /hubspotlinks\.com/i,
  /t\.yesware\.com/i,
  /sparkpostmail\.com\/q\//i,
  /postmarkapp\.com\/open/i,
  /trk\.klclick/i,
  /pixel\.inbox/i,
  /\/(?:track|pixel|beacon)\/(?:open|view|pixel)/i,
  /[?&](?:utm_source=email.*open|tracking_id=|open_pixel=)/i,
];

function isTrackingPixelTag(tag: string, src: string): boolean {
  if (KNOWN_TRACKER_PATTERNS.some((re) => re.test(src))) {
    return true;
  }

  const widthMatch = tag.match(/\bwidth\s*=\s*["']?\s*(\d+)(?:px)?\s*["']?/i);
  const heightMatch = tag.match(/\bheight\s*=\s*["']?\s*(\d+)(?:px)?\s*["']?/i);
  const w = widthMatch ? Number(widthMatch[1]) : null;
  const h = heightMatch ? Number(heightMatch[1]) : null;
  if (w !== null && h !== null && w <= 2 && h <= 2) {
    return true;
  }

  const styleMatch = tag.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const style = (styleMatch?.[1] || styleMatch?.[2] || "").toLowerCase();
  if (
    /display\s*:\s*none/.test(style) ||
    /visibility\s*:\s*hidden/.test(style) ||
    (/width\s*:\s*[01]px/.test(style) && /height\s*:\s*[01]px/.test(style))
  ) {
    return true;
  }

  return false;
}

function decodeHtmlAttrEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&#38;/g, "&")
    .replace(/&#x26;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Strips known email tracking pixels and rewrites external `<img src>` URLs
 * through `/api/images/proxy` so senders cannot capture the reader's IP or
 * user-agent.
 */
export function rewriteEmailHtmlForPrivacy(
  html: string,
  options: { blockTrackers: boolean; proxyImages: boolean }
): PrivacyRewriteResult {
  if (!html) return { html: "", blockedTrackers: 0, proxiedImages: 0 };

  let blockedTrackers = 0;
  let proxiedImages = 0;

  const rewritten = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawSrc = decodeHtmlAttrEntities(
      (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || "").trim()
    );
    if (!rawSrc) return tag;

    if (options.blockTrackers && isTrackingPixelTag(tag, rawSrc)) {
      blockedTrackers += 1;
      return "";
    }

    const normalizedSrc = rawSrc.startsWith("//") ? `https:${rawSrc}` : rawSrc;

    if (
      options.proxyImages &&
      /^https?:\/\//i.test(normalizedSrc) &&
      !normalizedSrc.startsWith("/api/images/proxy")
    ) {
      proxiedImages += 1;
      const proxiedUrl = `/api/images/proxy?url=${encodeURIComponent(normalizedSrc)}`;
      return tag.replace(
        /\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
        `src="${proxiedUrl}"`
      );
    }

    return tag;
  });

  return { html: rewritten, blockedTrackers, proxiedImages };
}
