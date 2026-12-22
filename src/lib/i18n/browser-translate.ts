/**
 * Client-side translation & language detection using the browser's built-in
 * Translator and LanguageDetector APIs (zero server load, sub-second latency,
 * email text never leaves the user's device). By default only language packs
 * already on the device are used, because a first download can take minutes;
 * pass allowDownload to accept that wait when the server can't translate.
 */

import { cleanHtmlForTranslation, cleanTextForLanguageDetection } from "./translate";

interface BrowserLanguageDetector {
  detect(input: string): Promise<Array<{ detectedLanguage?: string; confidence?: number }>>;
}

interface BrowserLanguageDetectorStatic {
  availability?(options?: { expectedInputLanguages?: string[] }): Promise<string>;
  create(options?: { expectedInputLanguages?: string[] }): Promise<BrowserLanguageDetector>;
}

interface BrowserTranslator {
  translate(input: string): Promise<string>;
}

interface BrowserTranslatorStatic {
  availability(options: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(options: { sourceLanguage: string; targetLanguage: string }): Promise<BrowserTranslator>;
}

function getLanguageDetectorApi(): BrowserLanguageDetectorStatic | null {
  if (typeof globalThis === "undefined") return null;
  const api = (globalThis as unknown as { LanguageDetector?: BrowserLanguageDetectorStatic }).LanguageDetector;
  return api && typeof api.create === "function" ? api : null;
}

function getTranslatorApi(): BrowserTranslatorStatic | null {
  if (typeof globalThis === "undefined") return null;
  const api = (globalThis as unknown as { Translator?: BrowserTranslatorStatic }).Translator;
  return api && typeof api.availability === "function" && typeof api.create === "function" ? api : null;
}

/** "available" means the pack is on the device; other usable states need a download first. */
function canUse(availability: string, allowDownload: boolean): boolean {
  return availability === "available" || (allowDownload && availability !== "unavailable");
}

let detectorPromise: Promise<BrowserLanguageDetector | null> | null = null;
const translatorCache = new Map<string, Promise<BrowserTranslator | null>>();

async function getDetector(allowDownload: boolean): Promise<BrowserLanguageDetector | null> {
  const api = getLanguageDetectorApi();
  if (!api) return null;
  if (detectorPromise) return detectorPromise;
  try {
    if (typeof api.availability === "function" && !canUse(await api.availability(), allowDownload)) return null;
    detectorPromise ??= api.create().catch(() => {
      detectorPromise = null;
      return null;
    });
    return await detectorPromise;
  } catch {
    return null;
  }
}

async function getTranslator(
  sourceLanguage: string,
  targetLanguage: string,
  allowDownload: boolean
): Promise<BrowserTranslator | null> {
  const api = getTranslatorApi();
  if (!api) return null;
  const key = `${sourceLanguage}->${targetLanguage}`;
  const cached = translatorCache.get(key);
  if (cached) return cached;

  try {
    if (!canUse(await api.availability({ sourceLanguage, targetLanguage }), allowDownload)) return null;
    const p = api.create({ sourceLanguage, targetLanguage }).catch(() => {
      translatorCache.delete(key);
      return null;
    });
    translatorCache.set(key, p);
    return await p;
  } catch {
    return null;
  }
}

export async function detectLanguageInBrowser(
  text: string,
  allowDownload = false
): Promise<{ language: string; confidence: number } | null> {
  const sample = cleanTextForLanguageDetection(text).slice(0, 800);
  const letterCount = (sample.match(/\p{L}/gu) || []).length;
  if (sample.length < 12 || letterCount < 12) return null;

  const detector = await getDetector(allowDownload);
  if (!detector) return null;

  try {
    const results = await detector.detect(sample);
    const top = results?.[0];
    if (!top?.detectedLanguage || top.detectedLanguage === "und") return null;
    const lang = top.detectedLanguage.split("-")[0].toLowerCase();
    const confidence = Math.round((Number(top.confidence) || 0) * 10000) / 100;
    return { language: lang, confidence };
  } catch {
    return null;
  }
}

// Matches inline or line-wrapped parenthesized/bracketed URLs and email addresses so they are never translated.
const INLINE_TOKEN_RE = /(\(\s*https?:\/\/[^)]+\)|\[\s*https?:\/\/[^\]]+\]|https?:\/\/[^\s<>"')\]}]+|www\.[^\s<>"')\]}]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi;
const HAS_LETTER_RE = /\p{L}/u;

type SegmentPart = { translate: boolean; value: string };

/** Split a string into translatable prose chunks and untouched URL/email tokens. */
export function splitProtectedTokens(text: string): SegmentPart[] {
  if (!text) return [];
  const parts: SegmentPart[] = [];
  let last = 0;
  INLINE_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (m.index > last) {
      const before = text.slice(last, m.index);
      parts.push({ translate: HAS_LETTER_RE.test(before), value: before });
    }
    parts.push({ translate: false, value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    const tail = text.slice(last);
    parts.push({ translate: HAS_LETTER_RE.test(tail), value: tail });
  }
  return parts;
}

async function translateStringsBatch(
  strings: string[],
  translator: BrowserTranslator
): Promise<string[]> {
  if (!strings.length) return [];

  const splitPerString: SegmentPart[][] = [];
  const uniqueToTranslate: string[] = [];
  const seen = new Map<string, number>();

  for (const s of strings) {
    const parts = splitProtectedTokens(s);
    splitPerString.push(parts);
    for (const part of parts) {
      if (!part.translate) continue;
      const core = part.value.trim();
      if (!core || !HAS_LETTER_RE.test(core)) {
        part.translate = false;
        continue;
      }
      if (!seen.has(core)) {
        seen.set(core, uniqueToTranslate.length);
        uniqueToTranslate.push(core);
      }
    }
  }

  const translatedUnique = await Promise.all(
    uniqueToTranslate.map((text) => translator.translate(text).catch(() => text))
  );

  return splitPerString.map((parts) =>
    parts
      .map((part) => {
        if (!part.translate) return part.value;
        const lead = part.value.slice(0, part.value.length - part.value.trimStart().length);
        const trail = part.value.slice(part.value.trimEnd().length);
        const core = part.value.trim();
        const idx = seen.get(core);
        return idx === undefined ? part.value : `${lead}${translatedUnique[idx]}${trail}`;
      })
      .join("")
  );
}

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "HEAD", "NOSCRIPT", "SVG", "CODE", "PRE", "TITLE"]);

async function translateHtmlInBrowser(
  rawHtml: string,
  translator: BrowserTranslator
): Promise<string> {
  const cleaned = cleanHtmlForTranslation(rawHtml);
  if (!cleaned) return "";

  const doc = new DOMParser().parseFromString(cleaned, "text/html");
  const textNodes: Array<{ node: Text; lead: string; core: string; trail: string }> = [];

  const walk = (el: Node) => {
    if (el.nodeType === Node.ELEMENT_NODE) {
      if (SKIP_TAGS.has((el as Element).tagName.toUpperCase())) return;
      for (let child = el.firstChild; child; child = child.nextSibling) {
        walk(child);
      }
      return;
    }
    if (el.nodeType === Node.TEXT_NODE) {
      const val = el.nodeValue || "";
      const core = val.trim();
      if (!core || !HAS_LETTER_RE.test(core)) return;
      const lead = val.slice(0, val.length - val.trimStart().length);
      const trail = val.slice(val.trimEnd().length);
      textNodes.push({ node: el as Text, lead, core, trail });
    }
  };

  walk(doc.body || doc.documentElement);
  if (!textNodes.length) return cleaned;

  const translated = await translateStringsBatch(
    textNodes.map((t) => t.core),
    translator
  );
  for (let i = 0; i < textNodes.length; i++) {
    const t = textNodes[i];
    t.node.nodeValue = `${t.lead}${translated[i]}${t.trail}`;
  }
  return doc.body ? doc.body.innerHTML : doc.documentElement.innerHTML;
}

export interface BrowserTranslateResult {
  subject: string;
  textBody: string;
  htmlBody?: string;
  detectedLanguage?: string;
  targetLang: string;
  provider: "browser";
}

export async function translateEmailInBrowser(input: {
  subject: string;
  textBody: string;
  htmlBody?: string;
  sourceLang?: string;
  targetLang: string;
  allowDownload?: boolean;
}): Promise<BrowserTranslateResult | null> {
  const allowDownload = input.allowDownload ?? false;
  const targetLang = input.targetLang.trim().toLowerCase();
  let sourceLang = input.sourceLang?.trim().toLowerCase();
  if (!sourceLang || sourceLang === "auto") {
    const det = await detectLanguageInBrowser(`${input.subject}\n${input.textBody}`, allowDownload);
    if (!det || det.confidence < 50) return null;
    sourceLang = det.language;
  }

  if (sourceLang === targetLang) {
    return {
      subject: input.subject,
      textBody: input.textBody,
      ...(input.htmlBody?.trim() ? { htmlBody: input.htmlBody } : {}),
      detectedLanguage: sourceLang,
      targetLang,
      provider: "browser",
    };
  }

  const translator = await getTranslator(sourceLang, targetLang, allowDownload);
  if (!translator) return null;

  const useHtml = Boolean(input.htmlBody?.trim());
  const [translatedSubject, translatedBody] = await Promise.all([
    HAS_LETTER_RE.test(input.subject || "")
      ? translateStringsBatch([input.subject], translator).then((r) => r[0] ?? input.subject)
      : Promise.resolve(input.subject || ""),
    useHtml
      ? translateHtmlInBrowser(input.htmlBody!, translator)
      : translatePlainTextInBrowser(input.textBody || "", translator),
  ]);

  return {
    subject: translatedSubject,
    textBody: useHtml ? input.textBody : translatedBody,
    ...(useHtml ? { htmlBody: translatedBody } : {}),
    detectedLanguage: sourceLang,
    targetLang,
    provider: "browser",
  };
}

async function translatePlainTextInBrowser(
  text: string,
  translator: BrowserTranslator
): Promise<string> {
  if (!text.trim()) return text;
  // Split around multi-line URLs/emails before line-splitting so wrapped links stay intact.
  const parts = splitProtectedTokens(text);
  const lineRefs: Array<{ partIdx: number; lineIdx: number; lead: string }> = [];
  const cores: string[] = [];
  const partLines = parts.map((p) => (p.translate ? p.value.split("\n") : [p.value]));

  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    if (!parts[pIdx].translate) continue;
    const lines = partLines[pIdx];
    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const core = lines[lIdx].trim();
      if (core && HAS_LETTER_RE.test(core)) {
        const lead = lines[lIdx].slice(0, lines[lIdx].length - lines[lIdx].trimStart().length);
        lineRefs.push({ partIdx: pIdx, lineIdx: lIdx, lead });
        cores.push(core);
      }
    }
  }
  if (!cores.length) return text;
  const translated = await translateStringsBatch(cores, translator);
  for (let j = 0; j < lineRefs.length; j++) {
    const { partIdx, lineIdx, lead } = lineRefs[j];
    partLines[partIdx][lineIdx] = `${lead}${translated[j]}`;
  }
  return partLines.map((lines) => lines.join("\n")).join("");
}
