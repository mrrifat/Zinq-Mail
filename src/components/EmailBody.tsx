"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { sanitizeEmailHtml } from "@/lib/sanitize-html";
import { rewriteEmailHtmlForPrivacy } from "@/lib/mail/tracker-proxy";
import type { ThemeId } from "@/lib/themes";

interface EmailBodyProps {
  htmlBody: string;
  textBody: string;
  isDark: boolean;
  themeId?: ThemeId;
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
  cream: { onLight: "#B4481C", onDark: "#E8693A" },
  galvanized: { onLight: "#B4481C", onDark: "#E8693A" },
  carbon: { onLight: "#B4481C", onDark: "#E8693A" },
  "high-contrast": { onLight: "#B4481C", onDark: "#E8693A" },
  nordic: { onLight: "#0369A1", onDark: "#38BDF8" },
  obsidian: { onLight: "#1D4ED8", onDark: "#60A5FA" },
  nebula: { onLight: "#4338CA", onDark: "#818CF8" },
  forest: { onLight: "#047857", onDark: "#34D399" },
  paper: { onLight: "#B45309", onDark: "#FBBF24" },
  sunset: { onLight: "#BE123C", onDark: "#FB7185" },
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

export function buildEmailSrcDoc(
  bodyHtml: string,
  isDark: boolean,
  showRemote: boolean,
  themeId?: ThemeId
): string {
  const hasOwnBg = hasExplicitBackground(bodyHtml);
  const useDarkSurface = isDark && !hasOwnBg;
  const textColor = useDarkSurface ? "#e2e8f0" : "#1e293b";
  const mutedColor = useDarkSurface ? "#94a3b8" : "#64748b";
  const linkColor = getThemeLinkColor(themeId, useDarkSurface);
  const codeBg = useDarkSurface
    ? "rgba(255,255,255,0.08)"
    : "rgba(15,23,42,0.06)";
  const bodySurface =
    isDark && hasOwnBg
      ? "background: #ffffff; border-radius: 10px; padding: 12px;"
      : "background: transparent; padding: 0;";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${contentPolicy(showRemote, true)}" />
<base target="_blank" />
<style>
  html, body {
    overflow-y: hidden;
    overflow-x: auto;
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
  }
  /* Ensure simple HTML emails without explicit backgrounds remain readable in dark themes */
  ${
    useDarkSurface
      ? `body, div, p, span, li, td, th, h1, h2, h3, h4 { color: ${textColor} !important; }`
      : ""
  }
  :where(a):not([style*="background" i]) { color: ${linkColor}; text-decoration: underline; }
  code, pre {
    background: ${codeBg};
    padding: 2px 6px;
    border-radius: 6px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12.5px;
  }
  ul, ol { padding-left: 20px; margin: 10px 0; }
  li { margin: 4px 0; }
  blockquote {
    border-left: 3px solid ${mutedColor};
    margin: 12px 0;
    padding-left: 12px;
    color: ${mutedColor} !important;
  }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  ${
    showRemote
      ? ""
      : `img[src^="http:" i], img[src^="https:" i], img[src^="//"] { display: none !important; }`
  }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

export function EmailBody({ htmlBody, textBody, isDark, themeId }: EmailBodyProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  // Remember which email the reader allowed, so a different email starts blocked.
  const [remoteAllowedFor, setRemoteAllowedFor] = useState<string | null>(null);
  const showRemote = remoteAllowedFor === htmlBody;

  // Size the frame to its content so short emails don't leave a gap.
  // The frame is same-origin (so we can measure it) but scripts stay disabled.
  const measure = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc?.body) return;
    const h = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
    if (h > 0) setHeight(h + 4);
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let observer: ResizeObserver | undefined;
    const onLoad = () => {
      const doc = frame.contentDocument;
      if (doc) {
        doc.querySelectorAll("a").forEach((a) => {
          const parent = a.parentElement;
          const aBg = getComputedStyle(a).backgroundColor;
          const hasOwnBg = aBg !== "rgba(0, 0, 0, 0)" && aBg !== "transparent";
          const parentHasColor = Boolean(parent?.style?.color);
          const parentBg = parent ? getComputedStyle(parent).backgroundColor : "";
          const parentHasBg =
            Boolean(parentBg) &&
            parentBg !== "rgba(0, 0, 0, 0)" &&
            parentBg !== "transparent";
          if ((hasOwnBg || (parentHasBg && parentHasColor)) && !a.style.color) {
            a.style.color = "inherit";
          }
        });
      }
      measure();
      if (doc?.body && typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure);
        observer.observe(doc.body);
      }
      doc
        ?.querySelectorAll("img")
        .forEach((img) => img.addEventListener("load", measure));
    };
    frame.addEventListener("load", onLoad);
    return () => {
      frame.removeEventListener("load", onLoad);
      observer?.disconnect();
    };
  }, [measure, htmlBody, isDark, showRemote, themeId]);

  if (!htmlBody) {
    return (
      <pre className="whitespace-pre-wrap font-sans text-[14px] text-slate-800 dark:text-slate-200 leading-relaxed">
        {textBody}
      </pre>
    );
  }

  const sanitized = sanitizeEmailHtml(htmlBody);
  const privacy = rewriteEmailHtmlForPrivacy(sanitized, {
    blockTrackers: true,
    proxyImages: showRemote,
  });
  const bodyHtml = privacy.html;
  const remote = hasRemoteContent(bodyHtml);
  const srcDoc = buildEmailSrcDoc(bodyHtml, isDark, showRemote, themeId);

  return (
    <>
      {((remote && !showRemote) || privacy.blockedTrackers > 0) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/10 dark:border-white/15 px-3 py-2 text-[12.5px] text-[var(--env-muted)]">
          <div className="flex flex-wrap items-center gap-2">
            {privacy.blockedTrackers > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[11px] font-medium">
                Blocked {privacy.blockedTrackers}{" "}
                {privacy.blockedTrackers === 1 ? "tracker" : "trackers"}
              </span>
            )}
            {remote && !showRemote && (
              <span>
                External images are hidden to protect your privacy.
              </span>
            )}
          </div>
          {remote && !showRemote && (
            <button
              type="button"
              onClick={() => setRemoteAllowedFor(htmlBody)}
              className="font-medium text-[var(--env-text,inherit)] underline cursor-pointer"
            >
              Show images via proxy
            </button>
          )}
        </div>
      )}
      <iframe
        key={showRemote ? "remote" : "blocked"}
        ref={frameRef}
        title="Email content"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={srcDoc}
        style={{ height }}
        className="w-full border-0 bg-transparent block"
      />
    </>
  );
}
