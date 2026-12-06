export interface TranslateEmailInput {
  subject: string;
  textBody: string;
  targetLang: string;
  sourceLang?: string;
}

export interface TranslateEmailResult {
  subject: string;
  textBody: string;
  detectedLanguage?: string;
  provider: "azure" | "libretranslate";
  targetLang: string;
}

export function getTranslationProvider(): "azure" | "libretranslate" | null {
  if (process.env.AZURE_TRANSLATOR_KEY?.trim()) return "azure";
  if (process.env.LIBRETRANSLATE_URL?.trim()) return "libretranslate";
  return null;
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
    const translateOne = async (text: string) => {
      if (!text.trim()) return { translatedText: text, detectedLanguage: undefined };
      const res = await fetchImpl(`${base}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          q: text,
          source: input.sourceLang || "auto",
          target: targetLang,
          format: "text",
          ...(apiKey ? { api_key: apiKey } : {}),
        }),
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

    const [subjRes, bodyRes] = await Promise.all([
      translateOne(input.subject || ""),
      translateOne(input.textBody || ""),
    ]);

    return {
      subject: subjRes.translatedText ?? input.subject,
      textBody: bodyRes.translatedText ?? input.textBody,
      detectedLanguage: bodyRes.detectedLanguage?.language,
      provider: "libretranslate",
      targetLang,
    };
  }

  throw new Error(
    "Email translation is not configured. Set AZURE_TRANSLATOR_KEY or LIBRETRANSLATE_URL."
  );
}
