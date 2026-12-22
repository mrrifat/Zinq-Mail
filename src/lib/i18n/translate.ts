export interface TranslateEmailInput {
  subject: string;
  textBody: string;
  /** When set (LibreTranslate only), the HTML is translated with its formatting kept. */
  htmlBody?: string;
  targetLang: string;
  sourceLang?: string;
}

export interface TranslateEmailResult {
  subject: string;
  textBody: string;
  htmlBody?: string;
  detectedLanguage?: string;
  provider: "azure" | "libretranslate";
  targetLang: string;
  /** "better" when the slower, stronger model made it. */
  quality?: "better";
}

export function getTranslationProvider(): "azure" | "libretranslate" | null {
  if (process.env.AZURE_TRANSLATOR_KEY?.trim()) return "azure";
  if (process.env.LIBRETRANSLATE_URL?.trim()) return "libretranslate";
  return null;
}

/** Never reuse output from the retired server model catalogue. */
export function translationCacheProvider(provider: "azure" | "libretranslate"): string {
  return provider === "libretranslate" ? "libretranslate:opus-mt-v2" : "azure:v2";
}

/** Cache name of the "Better translation" output. It is preferred over the quick one. */
export const BETTER_CACHE_PROVIDER = "libretranslate:hy-mt3-v1";

export type BetterTranslation =
  | { status: "done"; result: TranslateEmailResult }
  | { status: "pending"; done: number; total: number }
  | { status: "too_long" | "busy" };

/** Ask our own server for the slower, stronger translation. Repeat the call until it is done. */
export async function translateEmailBetter(
  input: TranslateEmailInput,
  fetchImpl: typeof fetch = fetch
): Promise<BetterTranslation> {
  const base = process.env.LIBRETRANSLATE_URL?.trim().replace(/\/+$/, "");
  if (!base || getTranslationProvider() !== "libretranslate") return { status: "busy" };
  const apiKey = process.env.LIBRETRANSLATE_API_KEY?.trim();
  const html = input.htmlBody?.trim() ? cleanHtmlForTranslation(input.htmlBody) : "";
  const useHtml = html.length > 0 && html.length <= MAX_TRANSLATE_HTML_CHARS;
  const ask = async (q: string, format: "text" | "html", source: string) => {
    const res = await fetchImpl(`${base}/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        q,
        source,
        target: input.targetLang,
        format,
        quality: "better",
        ...(apiKey ? { api_key: apiKey } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 413) return "too_long" as const;
    if (!res.ok) return "busy" as const;
    return (await res.json()) as {
      translatedText?: string;
      pending?: boolean;
      done?: number;
      total?: number;
      detectedLanguage?: { language?: string };
    };
  };

  const body = await ask(useHtml ? html : input.textBody, useHtml ? "html" : "text", input.sourceLang || "auto");
  if (typeof body === "string") return { status: body };
  if (body.pending) return { status: "pending", done: body.done ?? 0, total: body.total ?? 0 };
  const detected = body.detectedLanguage?.language ?? input.sourceLang;
  // The subject is short, so it follows once the body is ready and its language is known.
  const subject = input.subject.trim() ? await ask(input.subject, "text", detected || "auto") : null;
  if (typeof subject === "string") return { status: "busy" };
  if (subject?.pending) return { status: "pending", done: 1, total: 1 };
  return {
    status: "done",
    result: {
      subject: subject?.translatedText ?? input.subject,
      textBody: useHtml ? input.textBody : body.translatedText ?? input.textBody,
      ...(useHtml ? { htmlBody: body.translatedText ?? html } : {}),
      detectedLanguage: detected,
      provider: "libretranslate",
      targetLang: input.targetLang,
      quality: "better",
    },
  };
}

/** Whether the "Better translation" model is loaded and can be offered. */
export async function isBetterTranslationReady(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const base = process.env.LIBRETRANSLATE_URL?.trim().replace(/\/+$/, "");
  if (!base || getTranslationProvider() !== "libretranslate") return false;
  try {
    const res = await fetchImpl(`${base}/better`, { signal: AbortSignal.timeout(3000) });
    return res.ok && ((await res.json()) as { ready?: boolean }).ready === true;
  } catch {
    return false;
  }
}

export async function translateEmailContent(
  input: TranslateEmailInput,
  fetchImpl: typeof fetch = fetch
): Promise<TranslateEmailResult> {
  const targetLang = input.targetLang.trim().toLowerCase();
  if (!targetLang || !/^[a-z]{2,5}(?:-[a-z0-9]{2,4})?$/.test(targetLang)) {
    throw new Error("Invalid target language code");
  }

  const azureKey = process.env.AZURE_TRANSLATOR_KEY?.trim();
  if (azureKey) {
    const endpoint = (
      process.env.AZURE_TRANSLATOR_ENDPOINT ||
      "https://api.cognitive.microsofttranslator.com"
    ).replace(/\/+$/, "");
    const region = process.env.AZURE_TRANSLATOR_REGION?.trim();
    const params = new URLSearchParams({
      "api-version": "3.0",
      to: targetLang,
    });
    if (input.sourceLang && input.sourceLang !== "auto") {
      params.set("from", input.sourceLang);
    }

    const headers: Record<string, string> = {
      "Ocp-Apim-Subscription-Key": azureKey,
      "Content-Type": "application/json",
    };
    if (region) {
      headers["Ocp-Apim-Subscription-Region"] = region;
    }

    const res = await fetchImpl(`${endpoint}/translate?${params.toString()}`, {
      method: "POST",
      headers,
      body: JSON.stringify([
        { Text: input.subject || "" },
        { Text: input.textBody || "" },
      ]),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "Azure Translator error");
      throw new Error(
        `Azure Translator failed (${res.status}): ${errText.slice(0, 160)}`
      );
    }

    const data = (await res.json()) as Array<{
      detectedLanguage?: { language?: string };
      translations?: Array<{ text?: string }>;
    }>;

    return {
      subject: data[0]?.translations?.[0]?.text ?? input.subject,
      textBody: data[1]?.translations?.[0]?.text ?? input.textBody,
      detectedLanguage: data[1]?.detectedLanguage?.language || data[0]?.detectedLanguage?.language,
      provider: "azure",
      targetLang,
    };
  }

  const libreUrl = process.env.LIBRETRANSLATE_URL?.trim();
  if (libreUrl) {
    const base = libreUrl.replace(/\/+$/, "");
    const apiKey = process.env.LIBRETRANSLATE_API_KEY?.trim();
    const resolvedSource = input.sourceLang?.trim().toLowerCase() || "auto";

    if (resolvedSource !== "auto" && resolvedSource === targetLang) {
      return {
        subject: input.subject,
        textBody: input.textBody,
        ...(input.htmlBody?.trim() ? { htmlBody: input.htmlBody } : {}),
        detectedLanguage: resolvedSource,
        provider: "libretranslate",
        targetLang,
      };
    }

    const translateOne = async (
      text: string,
      format: "text" | "html" = "text",
      source = resolvedSource
    ) => {
      if (!text.trim()) return { translatedText: text, detectedLanguage: undefined };
      const res = await fetchImpl(`${base}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          q: text,
          source,
          target: targetLang,
          format,
          ...(apiKey ? { api_key: apiKey } : {}),
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "LibreTranslate error");
        throw new Error(
          `LibreTranslate failed (${res.status}): ${errText.slice(0, 160)}`
        );
      }
      return (await res.json()) as {
        translatedText?: string;
        detectedLanguage?: { language?: string };
      };
    };

    const cleanedHtml = input.htmlBody?.trim()
      ? cleanHtmlForTranslation(input.htmlBody)
      : "";
    const useHtml = cleanedHtml.length > 0 && cleanedHtml.length <= MAX_TRANSLATE_HTML_CHARS;

    const [subjRes, bodyRes] = await Promise.all([
      translateOne(input.subject || ""),
      useHtml
        ? translateOne(cleanedHtml, "html").catch(() =>
            translateOne(input.textBody || "", "text")
          )
        : translateOne(input.textBody || "", "text"),
    ]);

    return {
      subject: subjRes.translatedText ?? input.subject,
      textBody: useHtml ? input.textBody : bodyRes.translatedText ?? input.textBody,
      ...(useHtml ? { htmlBody: bodyRes.translatedText ?? cleanedHtml } : {}),
      detectedLanguage:
        bodyRes.detectedLanguage?.language ??
        (resolvedSource !== "auto" ? resolvedSource : undefined),
      provider: "libretranslate",
      targetLang,
    };
  }

  throw new Error(
    "Email translation is not configured. Set AZURE_TRANSLATOR_KEY or LIBRETRANSLATE_URL."
  );
}

export interface TranslateLanguage {
  code: string;
  name: string;
}

let languageCache: { at: number; list: TranslateLanguage[] } | null = null;

/** Languages the translation service can produce (cached for 10 minutes). */
export async function getTranslateLanguages(
  fetchImpl: typeof fetch = fetch
): Promise<TranslateLanguage[]> {
  const libreUrl = process.env.LIBRETRANSLATE_URL?.trim();
  if (!libreUrl || process.env.AZURE_TRANSLATOR_KEY?.trim()) return [];
  if (languageCache && Date.now() - languageCache.at < 10 * 60_000) {
    return languageCache.list;
  }
  try {
    const res = await fetchImpl(`${libreUrl.replace(/\/+$/, "")}/languages`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{ code?: string; name?: string }>;
    const list = data
      .filter((l) => l.code && l.name)
      .map((l) => ({ code: String(l.code), name: String(l.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    languageCache = { at: Date.now(), list };
    return list;
  } catch {
    return [];
  }
}

const MAX_TRANSLATE_CHARS = 15000;

/** Turn an email's HTML into readable plain text for translation. */
export function emailTextForTranslation(textBody: string, htmlBody: string): string {
  let text = textBody?.trim();
  if (!text) {
    text = (htmlBody || "")
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n\s*\n+/g, "\n\n")
      .trim();
  }
  return text.length > MAX_TRANSLATE_CHARS ? text.slice(0, MAX_TRANSLATE_CHARS) : text;
}

/**
 * Strip URLs, bracketed image/link targets, email addresses, and long opaque
 * tokens (JWTs, base64, tracking IDs) so language detection sees only natural prose.
 */
export function cleanTextForLanguageDetection(text: string): string {
  return (text || "")
    .replace(/\[https?:\/\/[^\]]*\]/gi, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\bwww\.\S+/gi, " ")
    .replace(/\S+@\S+\.\S+/g, " ")
    .replace(/\b\S{30,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Guess an email's language (LibreTranslate only). Null when unknown. */
export async function detectLanguage(
  text: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ language: string; confidence: number } | null> {
  const libreUrl = process.env.LIBRETRANSLATE_URL?.trim();
  const sample = cleanTextForLanguageDetection(text).slice(0, 800);
  const letterCount = (sample.match(/\p{L}/gu) || []).length;
  if (!libreUrl || sample.length < 12 || letterCount < 12) return null;
  try {
    const apiKey = process.env.LIBRETRANSLATE_API_KEY?.trim();
    const res = await fetchImpl(`${libreUrl.replace(/\/+$/, "")}/detect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: sample, ...(apiKey ? { api_key: apiKey } : {}) }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ language?: string; confidence?: number }>;
    const top = data[0];
    return top?.language ? { language: top.language, confidence: Number(top.confidence) || 0 } : null;
  } catch {
    return null;
  }
}

/** Largest HTML body we translate with formatting; bigger mails fall back to text. */
export const MAX_TRANSLATE_HTML_CHARS = 250000;

/**
 * Strip non-visible HTML bloat (scripts, styles, head, comments, extra whitespace)
 * before sending HTML to the translation service, so it translates faster and
 * stays under character limits without losing visible formatting.
 */
export function cleanHtmlForTranslation(html: string): string {
  return (html || "")
    .replace(/<(script|style|head|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/>\s{2,}</g, "> <")
    .trim();
}
