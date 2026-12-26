"use client";

import { useTranslations } from "next-intl";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertOctagon, MoreHorizontal } from "lucide-react";
import { sanitizeEmailHtml } from "@/lib/sanitize-html";
import { composeUrlForMailto } from "@/lib/mail/mailto";
import { linkifyEmailHtml, plainTextEmailHtml } from "@/lib/mail/linkify";
import { trimQuotedHtml, trimQuotedText } from "@/lib/mail/quoted-history";
import { rewriteEmailHtmlForPrivacy, TRACKED_LINK_ATTR, type TrackerHit } from "@/lib/mail/tracker-proxy";
import { companyLinkColour } from "@/lib/company-look";
import type { ThemeId } from "@/lib/themes";

interface EmailBodyProps {
  /** The email these bodies belong to: a new body for the same one is updated in place, without a blink. */
  messageId: string;
  htmlBody: string;
  textBody: string;
  isDark: boolean;
  themeId?: ThemeId;
  /** The reader chose "always show images" for this sender and the message passed DMARC. */
  autoShowRemote?: boolean;
  /** When set, offers "Always show from this sender" next to "Show images". */
  onAlwaysShowRemote?: () => void;
  /** Remove tracking pixels and clean tracked links. On unless the reader turned it off. */
  blockTrackers?: boolean;
  /** Ask before opening a link that still goes through a click tracker. On unless the reader turned it off. */
  warnTrackedLinks?: boolean;
  /** The reader ticked "Don't ask again" on the tracked-link warning. */
  onStopWarningTrackedLinks?: () => void;
  /** The email is in Spam: links and remote images stay off until the reader turns them on. */
  inSpam?: boolean;
  /** Moves the email out of Spam. */
  onNotSpam?: () => void;
}

/** A long tracker link shown short: the site, then a trimmed path. */
export function shortLinkParts(href: string): { host: string; rest: string } {
  try {
    const url = new URL(href);
    const rest = url.pathname === "/" && !url.search ? "" : url.pathname + (url.search ? "?…" : "");
    return { host: url.hostname.replace(/^www\./, ""), rest: rest.length > 40 ? rest.slice(0, 39) + "…" : rest };
  } catch {
    return { host: href.length > 60 ? href.slice(0, 59) + "…" : href, rest: "" };
  }
}

function describeHit(hit: TrackerHit): string {
  const parts: string[] = [];
  if (hit.pixels) parts.push(`${hit.pixels} hidden ${hit.pixels === 1 ? "pixel" : "pixels"} removed`);
  if (hit.links) parts.push(`${hit.links} ${hit.links === 1 ? "link" : "links"} cleaned`);
  if (hit.flagged) parts.push(`${hit.flagged} tracked ${hit.flagged === 1 ? "link" : "links"} left (you'll be warned)`);
  return parts.join(", ");
}

// Remote images, stylesheets and fonts let a sender see when and where an
// email was opened (tracking pixels). They stay blocked until the reader asks.
const REMOTE_CONTENT_RE =
  /(?:\bsrc\s*=\s*["']?\s*(?:https?:)?\/\/)|(?:url\(\s*["']?\s*(?:https?:)?\/\/)|(?:<link\b[^>]*\bhref\s*=)|(?:\bbackground\s*=\s*["']?\s*(?:https?:)?\/\/)|(?:\bsrcset\s*=)/i;

// Emails that declare their own background (e.g. white receipt/newsletter cards)
// should not have their text forced to light colors in dark mode.
const EXPLICIT_BG_RE =
  /(?:\bbgcolor\s*=\s*["']?\s*(?!transparent\b|none\b)[^"'\s>]+)|(?:\bbackground(?:-color)?\s*:\s*(?!transparent\b|none\b|inherit\b|initial\b|unset\b)[^;}"']+)/i;

export function hasRemoteContent(html: string): boolean {
  return REMOTE_CONTENT_RE.test(html);
}

export function hasExplicitBackground(html: string): boolean {
  return EXPLICIT_BG_RE.test(html);
}

const THEME_LINK_COLORS: Record<ThemeId, { onLight: string; onDark: string }> = {
  "zinq-light": { onLight: "#B4481C", onDark: "#E8693A" },
  "zinq-dark": { onLight: "#B4481C", onDark: "#E8693A" },
  galvanized: { onLight: "#B4481C", onDark: "#E8693A" },
  carbon: { onLight: "#B4481C", onDark: "#E8693A" },
  "high-contrast": { onLight: "#B4481C", onDark: "#E8693A" },
  nordic: { onLight: "#0369A1", onDark: "#38BDF8" },
  obsidian: { onLight: "#1D4ED8", onDark: "#60A5FA" },
  nebula: { onLight: "#4338CA", onDark: "#818CF8" },
  forest: { onLight: "#047857", onDark: "#34D399" },
  paper: { onLight: "#B45309", onDark: "#FBBF24" },
  sunset: { onLight: "#BE123C", onDark: "#FB7185" },
  teal: { onLight: "#0F766E", onDark: "#2DD4BF" },
  cream: { onLight: "#7A4F2A", onDark: "#E3C9A0" },
  amber: { onLight: "#8A5A00", onDark: "#FBBF24" },
};

export function getThemeLinkColor(
  themeId: ThemeId | undefined,
  onDarkSurface: boolean
): string {
  const pair = (themeId && THEME_LINK_COLORS[themeId]) || THEME_LINK_COLORS["zinq-light"];
  return onDarkSurface ? pair.onDark : pair.onLight;
}

function contentPolicy(allowRemote: boolean, proxyOnly: boolean): string {
  if (!allowRemote) {
    return "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:";
  }
  return proxyOnly
    ? "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; font-src data:"
    : "default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline' *; font-src * data:; media-src *";
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readTagAttr(tag: string, attr: string): string {
  const re = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = tag.match(re);
  return decodeEntities((m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim());
}

function unwrapProxyImgUrl(src: string): string {
  if (!src.startsWith("/api/images/proxy")) return src;
  try {
    const q = src.split("?")[1] || "";
    const u = new URLSearchParams(q).get("url");
    return u || src;
  } catch {
    return src;
  }
}

const GENERIC_IMAGE_BASENAME_RE =
  /^(?:[0-9a-f-]{8,}|img[_-]?\d*|image[_-]?\d*|icon[_-]?\d*|logo[_-]?\d*|header[_-]?logo|footer[_-]?logo|email[_-]?header|email[_-]?footer|spacer|pixel|blank|banner|bg|background)$/i;

const TRAILING_UI_NOISE_RE = /^(?:button|btn|cta|img|image|icon|en|dark|light|[123]x)$/i;

const CTA_ACTION_RE =
  /\b(?:verify|confirm|activate|accept|approve|reset|sign[\s_-]*in|log[\s_-]*in|register|join|start|continue|complete|view|open|download|pay|manage|review|unsubscribe|button|btn|cta)\b/i;

function humanizeImageFilename(rawUrl: string): { label: string; hadButtonWord: boolean } | null {
  if (!rawUrl || rawUrl.startsWith("data:")) return null;
  let basename = "";
  try {
    const u = new URL(rawUrl, "https://zinq.local");
    const segs = u.pathname.split("/").filter(Boolean);
    basename = decodeURIComponent(segs[segs.length - 1] || "");
  } catch {
    basename = rawUrl.split(/[?#]/)[0]?.split("/").pop() || "";
  }
  basename = basename.replace(/\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i, "").trim();
  if (!basename || GENERIC_IMAGE_BASENAME_RE.test(basename)) return null;
  if (!/[a-zA-Z]{3,}/.test(basename)) return null;

  // Split camelCase and separators like verify-email-button -> ["verify", "email", "button"]
  const rawTokens = basename
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[-_.\s+]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^\d+$/.test(t));
  if (rawTokens.length === 0) return null;

  const hadButtonWord = rawTokens.some((t) => /^(?:button|btn|cta)$/i.test(t));
  const tokens = [...rawTokens];
  while (tokens.length > 1 && TRAILING_UI_NOISE_RE.test(tokens[tokens.length - 1])) {
    tokens.pop();
  }
  const joined = tokens.join(" ").toLowerCase();
  if (!joined || GENERIC_IMAGE_BASENAME_RE.test(joined.replace(/\s+/g, "_"))) return null;
  return {
    label: joined.charAt(0).toUpperCase() + joined.slice(1),
    hadButtonWord,
  };
}

function deriveActionFromHref(href: string): string {
  const lower = href.toLowerCase();
  if (/verify[_-]?email/.test(lower)) return "Verify email";
  if (/\bverify\b/.test(lower)) return "Verify";
  if (/\bconfirm/.test(lower)) return "Confirm";
  if (/\bactivate/.test(lower)) return "Activate account";
  if (/\breset/.test(lower)) return "Reset password";
  if (/\bunsubscribe/.test(lower)) return "Unsubscribe";
  if (/\binvite|\baccept/.test(lower)) return "Accept invitation";
  return "Open link";
}

/**
 * Unwraps nested `<!DOCTYPE>`, `<html>`, `<head>` and `<body>` tags inside full-document
 * HTML emails so an email's inline `<body style="...">` cannot hijack the iframe's own
 * `document.body` layout or dark-mode padding.
 */
export function unwrapEmailDocument(html: string): string {
  if (!html || !/<(?:!doctype|html|head|body)\b/i.test(html)) return html;

  const headStyles: string[] = [];
  let out = html.replace(/<head\b[^>]*>([\s\S]*?)<\/head>/gi, (_m, inner: string) => {
    const styles = inner.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi);
    if (styles) headStyles.push(...styles);
    return "";
  });

  out = out
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<\/?html\b[^>]*>/gi, "")
    .replace(/<body(\b[^>]*)>/gi, (_m, attrs: string) => {
      const bgColor = readTagAttr(`<body${attrs}>`, "bgcolor");
      const hasInlineBg = /\bbackground(?:-color)?\s*:/i.test(attrs);
      if (bgColor && !hasInlineBg) {
        if (/\bstyle\s*=\s*"/i.test(attrs)) {
          const withBg = attrs.replace(/\bstyle\s*=\s*"/i, `style="background-color:${bgColor};`);
          return `<div class="zq-email-doc-body"${withBg}>`;
        }
        return `<div class="zq-email-doc-body" style="background-color:${escapeHtml(bgColor)}"${attrs}>`;
      }
      return `<div class="zq-email-doc-body"${attrs}>`;
    })
    .replace(/<\/body>/gi, "</div>");

  return headStyles.length > 0 ? `${headStyles.join("\n")}\n${out}` : out;
}

/**
 * Adds a visible, clickable text/button fallback inside image-only `<a href="...">` links
 * (such as Oracle Cloud's `<a href="..."><img src=".../verify-email-button.png"></a>`) so
 * hiding external images or encountering a broken image never hides a primary CTA button.
 */
export function ensureLinkedImagesVisible(html: string): string {
  if (!html || !/<a\b/i.test(html) || !/<img\b/i.test(html)) return html;

  return html.replace(/<a(\b[^>]*)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
    if (inner.includes("zq-img-link-fallback") || !/<img\b/i.test(inner)) return full;

    const openTag = `<a${attrs}>`;
    const href = readTagAttr(openTag, "href");
    if (!href || href === "#") return full;

    // Leave links that already contain visible text untouched.
    const visibleText = decodeEntities(
      inner
        .replace(/<(?:style|script)\b[\s\S]*?<\/(?:style|script)>/gi, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<[^>]+>/g, "")
    ).trim();
    if (visibleText.length > 0) return full;

    const imgTags = inner.match(/<img\b[^>]*>/gi) || [];
    const remoteImgs = imgTags.filter((img) => {
      const src = readTagAttr(img, "src");
      return /^(?:https?:)?\/\//i.test(src) || src.startsWith("/api/images/proxy");
    });
    if (remoteImgs.length === 0) return full;

    let label = "";
    let hadButtonHint = false;

    for (const img of remoteImgs) {
      const rawAlt = readTagAttr(img, "alt") || readTagAttr(img, "title");
      const origSrc = unwrapProxyImgUrl(readTagAttr(img, "src"));
      const fromSrc = humanizeImageFilename(origSrc);
      if (fromSrc?.hadButtonWord) hadButtonHint = true;

      if (rawAlt) {
        if (/\.(?:png|jpe?g|gif|webp|svg)$/i.test(rawAlt)) {
          const fromAlt = humanizeImageFilename(rawAlt);
          if (fromAlt) {
            label = fromAlt.label;
            if (fromAlt.hadButtonWord) hadButtonHint = true;
            break;
          }
        } else {
          label = rawAlt;
          break;
        }
      }
      if (!label && fromSrc) {
        label = fromSrc.label;
      }
    }

    if (!label) {
      label = readTagAttr(openTag, "aria-label") || readTagAttr(openTag, "title");
    }
    if (!label) {
      label = deriveActionFromHref(href);
    }

    const isCta =
      hadButtonHint ||
      CTA_ACTION_RE.test(label) ||
      CTA_ACTION_RE.test(readTagAttr(openTag, "class")) ||
      /\b(?:background(?:-color)?|padding)\s*:/i.test(readTagAttr(openTag, "style"));

    const cls = isCta ? "zq-img-link-fallback zq-img-cta-fallback" : "zq-img-link-fallback";
    return `<a${attrs}>${inner}<span class="${cls}">${escapeHtml(label)}</span></a>`;
  });
}

/**
 * Zinq Mail's own emails (system-email.ts) bring their dark colours along. They
 * follow the app's theme here, not the computer's, and blend into the reading
 * pane instead of sitting on their own page colour.
 */
export function isZinqSystemEmail(html: string): boolean {
  // Anything written around it (a reply, a signature) means it needs the normal treatment.
  const outside = html
    .replace(/<(head|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<div class="zq-sys"[\s\S]*<!--\/zq-sys-->/, "");
  return html.includes('<div class="zq-sys"') && html.includes("<!--/zq-sys-->") && !outside.replace(/<[^>]*>/g, "").trim();
}

export function buildEmailSrcDoc(
  rawBodyHtml: string,
  isDark: boolean,
  showRemote: boolean,
  themeId?: ThemeId
): string {
  const isSystem = isZinqSystemEmail(rawBodyHtml);
  const bodyHtml = rawBodyHtml.includes('<div class="zq-sys"')
    ? rawBodyHtml.replace(/@media \(prefers-color-scheme: dark\)/g, isSystem && isDark ? "@media all" : "@media not all")
    : rawBodyHtml;
  const hasOwnBg = hasExplicitBackground(bodyHtml);
  const useDarkSurface = isDark && !hasOwnBg;
  const textColor = useDarkSurface ? "#e2e8f0" : "#1e293b";
  const mutedColor = useDarkSurface ? "#94a3b8" : "#64748b";
  const linkColor = companyLinkColour(useDarkSurface) ?? getThemeLinkColor(themeId, useDarkSurface);
  const codeBg = useDarkSurface
    ? "rgba(255,255,255,0.08)"
    : "rgba(15,23,42,0.06)";
  const bodySurface =
    isDark && hasOwnBg && !isSystem
      ? "background: #ffffff; border-radius: 10px; padding: 12px;"
      : "background: transparent; padding: 0;";
  const ctaBg = useDarkSurface ? "#e2e8f0" : "#1f2937";
  const ctaFg = useDarkSurface ? "#0f172a" : "#ffffff";

  const preparedHtml = ensureLinkedImagesVisible(unwrapEmailDocument(bodyHtml));

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${contentPolicy(showRemote, true)}" />
<base target="_blank" />
<style>
  html, body {
    overflow-y: hidden;
    overflow-x: hidden;
    margin: 0;
    background: transparent;
    color: ${textColor};
    font-family: Inter, "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.65;
    word-break: break-word;
  }
  html {
    padding: 0;
  }
  body {
    ${bodySurface}
    box-sizing: border-box;
    /* Holds the children's margins inside the body, so measuring gives the real content height. */
    display: flow-root;
  }
  #zq-mail-canvas {
    width: 100%;
    box-sizing: border-box;
    display: flow-root;
  }
  #zq-mail-canvas > :first-child { margin-top: 0; }
  #zq-mail-canvas > :last-child { margin-bottom: 0; }
  ${
    useDarkSurface
      ? `body, div, p, span, li, td, th, h1, h2, h3, h4 { color: ${textColor} !important; }
  :where(a) { color: ${linkColor}; text-decoration: underline; }`
      : ""
  }
  table {
    max-width: 100% !important;
    box-sizing: border-box;
  }
  td, th {
    box-sizing: border-box;
  }
  code, pre {
    background: ${codeBg};
    padding: 2px 6px;
    border-radius: 6px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12.5px;
  }
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  ul, ol { padding-left: 20px; margin: 10px 0; }
  li { margin: 4px 0; }
  blockquote {
    border-left: 3px solid ${mutedColor};
    margin: 12px 0;
    padding-left: 12px;
    color: ${mutedColor} !important;
  }
  img { max-width: 100% !important; height: auto !important; border-radius: 8px; }
  table img { border-radius: 0; }
  ${isSystem ? ".zq-sys { background: transparent !important; padding: 4px 0 !important; }" : ""}
  .zq-img-link-fallback {
    display: ${showRemote ? "none" : "inline"};
    color: ${linkColor};
    text-decoration: underline;
    font-weight: 500;
  }
  .zq-img-cta-fallback {
    display: ${showRemote ? "none" : "inline-block"};
    margin: 6px 0;
    padding: 9px 18px;
    border-radius: 6px;
    background: ${ctaBg};
    color: ${ctaFg} !important;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-weight: 600;
    font-size: 14px;
    line-height: 1.4;
    text-decoration: none !important;
  }
  a[data-zq-img-error="1"] .zq-img-link-fallback {
    display: inline !important;
  }
  a[data-zq-img-error="1"] .zq-img-cta-fallback {
    display: inline-block !important;
  }
  ${
    showRemote
      ? ""
      : `img[src^="http:" i], img[src^="https:" i], img[src^="//"] { display: none !important; }`
  }
</style>
</head>
<body><div id="zq-mail-canvas">${preparedHtml}</div></body>
</html>`;
}

/** The same document with every link switched off: nothing to click, open in a tab or copy. */
function withoutLinks(srcDoc: string): string {
  if (typeof DOMParser === "undefined") return srcDoc;
  const doc = new DOMParser().parseFromString(srcDoc, "text/html");
  doc.querySelectorAll("*").forEach((el) => {
    el.removeAttribute("href");
    el.removeAttribute("xlink:href");
  });
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

/** Give `current` the content of `next`, touching only the parts that differ. */
function updateChildren(current: Node, next: Node) {
  const now = Array.from(current.childNodes);
  const then = Array.from(next.childNodes);
  const doc = current.ownerDocument!;
  if (now.length !== then.length) {
    now.forEach((node) => current.removeChild(node));
    then.forEach((node) => current.appendChild(doc.importNode(node, true)));
    return;
  }
  now.forEach((node, i) => {
    if (node.isEqualNode(then[i])) return;
    const sameTag = node.hasChildNodes() && node.cloneNode(false).isEqualNode(then[i].cloneNode(false));
    if (sameTag) updateChildren(node, then[i]);
    else current.replaceChild(doc.importNode(then[i], true), node);
  });
}

export function EmailBody({
  messageId,
  htmlBody,
  textBody,
  isDark,
  themeId,
  autoShowRemote = false,
  onAlwaysShowRemote,
  blockTrackers = true,
  warnTrackedLinks = true,
  onStopWarningTrackedLinks,
  inSpam = false,
  onNotSpam,
}: EmailBodyProps) {
  const t = useTranslations("reader");
  const frameRef = useRef<HTMLIFrameElement>(null);
  const measuringRef = useRef(false);
  // Heights the frame was last given, to catch a layout that flips between two sizes.
  const heightHistoryRef = useRef<number[]>([]);
  const heightLockedRef = useRef(false);
  const [height, setHeight] = useState(40);
  // Remember which email the reader allowed, so a different email starts blocked.
  const [remoteAllowedFor, setRemoteAllowedFor] = useState<string | null>(null);
  // In Spam nothing loads by itself, not even for a sender whose images are always shown.
  const showRemote = (autoShowRemote && !inSpam) || remoteAllowedFor === messageId;
  const linksOff = inSpam && remoteAllowedFor !== messageId;
  const [showTrackerList, setShowTrackerList] = useState(false);
  // Which email's earlier conversation the reader unfolded.
  const [quotedOpenFor, setQuotedOpenFor] = useState<string | null>(null);
  // A link that still goes through a click tracker, waiting for the reader's OK.
  const [pendingLink, setPendingLink] = useState<{ href: string; company: string } | null>(null);
  const [showFullLink, setShowFullLink] = useState(false);
  const [dontAskAgain, setDontAskAgain] = useState(false);
  // Read inside the frame's click listener, which is set up once per load.
  const warnTrackedLinksRef = useRef(warnTrackedLinks);
  useEffect(() => {
    warnTrackedLinksRef.current = warnTrackedLinks;
  }, [warnTrackedLinks]);

  // Size the frame to its content and proportionally scale fixed-width tables/banners
  // that still exceed narrow mobile or split-pane widths so nothing clips on the right.
  const measure = useCallback(() => {
    if (measuringRef.current) return;
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    const win = frame?.contentWindow;
    if (!doc?.body || !win) return;

    measuringRef.current = true;
    try {
      const canvas = (doc.getElementById("zq-mail-canvas") as HTMLElement | null) || doc.body;
      if (canvas !== doc.body) {
        canvas.style.transform = "";
        canvas.style.width = "100%";
      }

      const bodyStyle = win.getComputedStyle(doc.body);
      const padX =
        (parseFloat(bodyStyle.paddingLeft) || 0) +
        (parseFloat(bodyStyle.paddingRight) || 0);
      const padY =
        (parseFloat(bodyStyle.paddingTop) || 0) +
        (parseFloat(bodyStyle.paddingBottom) || 0);
      const availWidth = Math.max(0, doc.documentElement.clientWidth - padX);
      const naturalWidth = Math.ceil(canvas.scrollWidth);

      let scrollbarAllowance = 0;
      if (canvas !== doc.body && availWidth > 0 && naturalWidth > availWidth + 2) {
        const scale = Math.max(0.5, availWidth / naturalWidth);
        canvas.style.width = `${naturalWidth}px`;
        canvas.style.transformOrigin = "top left";
        canvas.style.transform = `scale(${scale})`;
        const stillOverflows = naturalWidth * scale > availWidth + 2;
        const overflowMode = stillOverflows ? "auto" : "hidden";
        doc.documentElement.style.overflowX = overflowMode;
        doc.body.style.overflowX = overflowMode;
        if (stillOverflows) scrollbarAllowance = 16;
      } else {
        doc.documentElement.style.overflowX = "hidden";
        doc.body.style.overflowX = "hidden";
      }

      const contentHeight = Math.ceil(canvas.getBoundingClientRect().height + padY + scrollbarAllowance);
      if (contentHeight > 0 && !heightLockedRef.current) {
        const nextHeight = contentHeight + 2;
        const history = heightHistoryRef.current;
        const last = history[history.length - 1];
        const beforeLast = history[history.length - 2];
        if (
          last !== undefined &&
          beforeLast !== undefined &&
          Math.abs(last - nextHeight) > 1 &&
          Math.abs(beforeLast - nextHeight) <= 1
        ) {
          // Some emails change their layout when the frame's height changes, so each new
          // height brings back the previous one and the email blinks. Keep the taller one.
          heightLockedRef.current = true;
          const settled = Math.max(last, nextHeight);
          setHeight((prev) => (Math.abs(prev - settled) > 1 ? settled : prev));
          return;
        }
        if (last === undefined || Math.abs(last - nextHeight) > 1) {
          history.push(nextHeight);
          if (history.length > 4) history.shift();
        }
        setHeight((prev) => (Math.abs(prev - nextHeight) > 1 ? nextHeight : prev));
      }
    } finally {
      measuringRef.current = false;
    }
  }, []);

  // Fold the earlier conversation pasted under a reply behind a "•••" button.
  const trimmed = useMemo(
    () =>
      htmlBody
        ? trimQuotedHtml(
            sanitizeEmailHtml(htmlBody),
            typeof DOMParser === "undefined"
              ? undefined
              : (h) => new DOMParser().parseFromString(h, "text/html")
          )
        : trimQuotedText(textBody),
    [htmlBody, textBody]
  );
  const showQuoted = !trimmed.hasQuoted || quotedOpenFor === messageId;
  const shownBody = showQuoted
    ? htmlBody
      ? sanitizeEmailHtml(htmlBody)
      : textBody
    : trimmed.fresh;
  const sanitized = htmlBody
    ? linkifyEmailHtml(shownBody)
    : plainTextEmailHtml(shownBody);
  const privacy = rewriteEmailHtmlForPrivacy(sanitized, {
    blockTrackers,
    proxyImages: showRemote,
  });
  const bodyHtml = privacy.html;
  const remote = hasRemoteContent(bodyHtml);
  // In Spam the notice above the email turns images on together with links.
  const offerImages = remote && !showRemote && !inSpam;
  const builtDoc = buildEmailSrcDoc(bodyHtml, isDark, showRemote, themeId);
  const srcDoc = linksOff ? withoutLinks(builtDoc) : builtDoc;
  // The frame reloads only for another email or look; a new body for the same email is swapped in.
  const frameKey = [messageId, Boolean(htmlBody), isDark, showRemote, linksOff, themeId, companyLinkColour(isDark)].join("|");
  const [loaded, setLoaded] = useState({ key: frameKey, doc: srcDoc });
  if (loaded.key !== frameKey) setLoaded({ key: frameKey, doc: srcDoc });
  const frameDoc = loaded.key === frameKey ? loaded.doc : srcDoc;
  const srcDocRef = useRef(srcDoc);
  const showLatestRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let observer: ResizeObserver | undefined;
    let rafId = 0;
    let frameWidth = -1;
    heightHistoryRef.current = [];
    heightLockedRef.current = false;
    // A new width, or a picture that finished loading, can really change the height.
    const unlockHeight = () => {
      heightHistoryRef.current = [];
      heightLockedRef.current = false;
    };
    const scheduleMeasure = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    };

    let shownDoc = frameDoc;
    const showLatest = () => {
      const canvas = frame.contentDocument?.getElementById("zq-mail-canvas");
      if (!canvas || shownDoc === srcDocRef.current) return;
      shownDoc = srcDocRef.current;
      const next = new DOMParser().parseFromString(shownDoc, "text/html").getElementById("zq-mail-canvas");
      if (!next) return;
      // The canvas itself stays: it is being measured and carries the scaling styles.
      updateChildren(canvas, next);
      unlockHeight();
      scheduleMeasure();
    };

    const onLoad = () => {
      const doc = frame.contentDocument;
      const canvas = doc?.getElementById("zq-mail-canvas") || doc?.body;
      measure();

      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver((entries) => {
          for (const entry of entries) {
            if (entry.target !== frame) continue;
            const width = Math.round(entry.contentRect.width);
            if (frameWidth !== -1 && width !== frameWidth) unlockHeight();
            frameWidth = width;
          }
          scheduleMeasure();
        });
        observer.observe(frame);
        if (canvas) observer.observe(canvas);
      }

      doc?.addEventListener("click", (event) => {
        const target = event.target as Element | null;
        // An email address opens a new email in Zinq, not the computer's mail app.
        const address = target?.closest?.("a[href]")?.getAttribute("href")?.trim() || "";
        if (/^mailto:/i.test(address)) {
          event.preventDefault();
          window.open(composeUrlForMailto(address), "_blank", "noopener,noreferrer");
          return;
        }
        const link = target?.closest?.(`a[${TRACKED_LINK_ATTR}]`) as HTMLAnchorElement | null;
        if (!link || !/^https?:/i.test(link.href)) return;
        event.preventDefault();
        if (!warnTrackedLinksRef.current) {
          window.open(link.href, "_blank", "noopener,noreferrer");
          return;
        }
        setShowFullLink(false);
        setDontAskAgain(false);
        setPendingLink({ href: link.href, company: link.getAttribute(TRACKED_LINK_ATTR) || "a tracker" });
      });

      const onImgError = (img: HTMLImageElement) => {
        const anchor = img.closest("a");
        if (anchor?.querySelector(".zq-img-link-fallback")) {
          img.style.display = "none";
          anchor.setAttribute("data-zq-img-error", "1");
        }
        unlockHeight();
        scheduleMeasure();
      };
      // Caught on the way down, so pictures added by a later update count too.
      const isImg = (node: EventTarget | null) => (node as Element | null)?.nodeName === "IMG";
      doc?.addEventListener(
        "load",
        (event) => {
          if (!isImg(event.target)) return;
          unlockHeight();
          scheduleMeasure();
        },
        true
      );
      doc?.addEventListener(
        "error",
        (event) => {
          if (isImg(event.target)) onImgError(event.target as HTMLImageElement);
        },
        true
      );
      doc?.querySelectorAll("img").forEach((img) => {
        if (showRemote && img.complete && img.naturalWidth === 0 && img.getAttribute("src")) onImgError(img);
      });

      showLatestRef.current = showLatest;
      showLatest();
    };

    frame.addEventListener("load", onLoad);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      frame.removeEventListener("load", onLoad);
      showLatestRef.current = null;
      observer?.disconnect();
    };
  }, [measure, frameDoc, showRemote, linksOff]);

  useEffect(() => {
    srcDocRef.current = srcDoc;
    showLatestRef.current?.();
  }, [srcDoc]);

  return (
    <>
      {inSpam && (
        <div
          role="note"
          className="zq-no-print mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[var(--env-card-border)] bg-[var(--sl-muted,var(--env-row-hover))] px-3 py-2 text-[13px]"
        >
          <AlertOctagon className="h-4 w-4 shrink-0 text-[var(--env-muted)]" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 flex-1 basis-[14rem]">{linksOff ? t("spamLinksAndImagesOff") : t("spamLinksAndImagesOn")}</span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {linksOff && (
              <button
                type="button"
                onClick={() => setRemoteAllowedFor(messageId)}
                className="font-medium text-[var(--env-text,inherit)] underline cursor-pointer"
              >{t("turnOnLinksAndImages")}</button>
            )}
            {onNotSpam && (
              <button
                type="button"
                onClick={onNotSpam}
                className="font-medium text-[var(--env-text,inherit)] underline cursor-pointer"
              >{t("notSpam")}</button>
            )}
          </div>
        </div>
      )}
      {(offerImages || privacy.trackers.length > 0) && (
        <div
          className={`mb-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--env-muted)] ${
            // Only the tracker pill: show it on its own, without a box around it.
            offerImages ? "rounded-lg border border-black/10 dark:border-white/15 px-3 py-2" : ""
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {privacy.trackers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowTrackerList((v) => !v)}
                aria-expanded={showTrackerList}
                title={t("seeWhoWasTrackingThis")}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[12px] font-medium cursor-pointer hover:bg-emerald-500/15"
              >
                {privacy.blockedTrackers > 0
                  ? t("blockedTrackersCount", { count: privacy.blockedTrackers })
                  : t("trackedLinksCount", { count: privacy.flaggedLinks })}
                {" · "}
                {privacy.trackers.length === 1
                  ? privacy.trackers[0].company
                  : t("lengthCompanies", { length: privacy.trackers.length })}
              </button>
            )}
            {offerImages && (
              <span>{t("externalImagesAreHiddenTo")}</span>
            )}
          </div>
          {offerImages && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button
                type="button"
                onClick={() => setRemoteAllowedFor(messageId)}
                className="font-medium text-[var(--env-text,inherit)] underline cursor-pointer"
              >{t("showImagesViaProxy")}</button>
              {onAlwaysShowRemote && (
                <button
                  type="button"
                  onClick={() => {
                    setRemoteAllowedFor(messageId);
                    onAlwaysShowRemote();
                  }}
                  className="font-medium text-[var(--env-text,inherit)] underline cursor-pointer"
                >{t("alwaysShowFromThisSender")}</button>
              )}
            </div>
          )}
          {showTrackerList && privacy.trackers.length > 0 && (
            <ul className="basis-full mt-1 space-y-0.5 text-[12px]">
              {privacy.trackers.map((t) => (
                <li key={t.company}>
                  <span className="font-medium text-[var(--env-text,inherit)]">{t.company}</span>
                  {": "}
                  {describeHit(t)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {pendingLink && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="zq-tracked-link-title"
          className="zinq-modal fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setPendingLink(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-[var(--env-card-bg)] ring-1 ring-[var(--env-card-border)] p-5 text-[var(--env-text,inherit)] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="zq-tracked-link-title" className="text-[15px] font-semibold">{t("thisLinkIsTracked")}</h2>
            <p className="mt-2 text-[13px] text-[var(--env-muted)]">{t("itGoesThroughCompanyS", { company: pendingLink.company })}</p>
            {(() => {
              const { host, rest } = shortLinkParts(pendingLink.href);
              return (
                <div className="mt-3 rounded-lg bg-black/5 dark:bg-white/5 px-3 py-2 text-[12px]">
                  {showFullLink ? (
                    <p className="max-h-32 overflow-y-auto break-all text-[var(--env-muted)]">{pendingLink.href}</p>
                  ) : (
                    <p className="truncate" title={pendingLink.href}>
                      <span className="font-medium">{host}</span>
                      <span className="text-[var(--env-muted)]">{rest}</span>
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowFullLink((v) => !v)}
                    className="mt-1 text-[12px] text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                  >
                    {showFullLink ? t("hideFullLink") : t("showFullLink")}
                  </button>
                </div>
              );
            })()}
            {onStopWarningTrackedLinks && (
              <label className="mt-3 flex items-center gap-2 text-[13px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontAskAgain}
                  onChange={(e) => setDontAskAgain(e.target.checked)}
                  className="h-4 w-4 accent-[var(--env-accent)]"
                />{t("donTAskAgain")}</label>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setPendingLink(null)}
                className="rounded-lg px-3 py-1.5 text-[13px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >{t("donTOpen")}</button>
              <button
                type="button"
                onClick={() => {
                  window.open(pendingLink.href, "_blank", "noopener,noreferrer");
                  if (dontAskAgain) onStopWarningTrackedLinks?.();
                  setPendingLink(null);
                }}
                className="rounded-lg bg-[var(--env-accent)] hover:bg-[var(--env-accent-hover)] px-3 py-1.5 text-[13px] font-medium text-[var(--env-on-accent)] cursor-pointer"
              >{t("openAnyway")}</button>
            </div>
          </div>
        </div>
      )}
      <iframe
        key={linksOff ? "links-off" : showRemote ? "remote" : "blocked"}
        ref={frameRef}
        title={t("emailContent")}
        sandbox={linksOff ? "allow-same-origin" : "allow-same-origin allow-popups allow-popups-to-escape-sandbox"}
        srcDoc={frameDoc}
        style={{ height }}
        className="w-full border-0 bg-transparent block"
      />
      {trimmed.hasQuoted && (
        <button
          type="button"
          onClick={() => setQuotedOpenFor(showQuoted ? null : messageId)}
          aria-expanded={showQuoted}
          title={showQuoted ? t("hideEarlierMessages") : t("showEarlierMessages")}
          aria-label={showQuoted ? t("hideEarlierMessages") : t("showEarlierMessages")}
          className="mt-1 inline-flex h-5 items-center rounded-full bg-[var(--env-row-hover)] px-2 text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer transition-colors"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      )}
    </>
  );
}
