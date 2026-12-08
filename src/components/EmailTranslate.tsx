"use client";

import React, { useEffect, useState } from "react";
import { Languages, Loader2, X } from "lucide-react";
import type { TranslateLanguage } from "@/lib/i18n/translate";

// One request per page load for the language list, shared by every message.
let languagesPromise: Promise<TranslateLanguage[]> | null = null;
function loadLanguages(): Promise<TranslateLanguage[]> {
  if (!languagesPromise) {
    languagesPromise = fetch("/api/translate")
      .then((r) => (r.ok ? r.json() : { languages: [] }))
      .then((d: { languages?: TranslateLanguage[] }) => d.languages || [])
      .catch(() => []);
  }
  return languagesPromise;
}

const LAST_LANG_KEY = "zinq-translate-lang";

function pickDefault(list: TranslateLanguage[], preferred: string): string {
  const codes = new Set(list.map((l) => l.code));
  const candidates = [
    typeof window !== "undefined" ? window.localStorage.getItem(LAST_LANG_KEY) : null,
    preferred,
    typeof navigator !== "undefined" ? navigator.language?.split("-")[0] : null,
    "en",
  ];
  return candidates.find((c): c is string => !!c && codes.has(c)) || list[0]?.code || "en";
}

interface Result {
  subject: string;
  textBody: string;
  detectedLanguage?: string;
  targetLang: string;
}

/**
 * "Translate" link under an open email. Translation runs on our own
 * LibreTranslate server, so the email never leaves Zinq.
 */
export function EmailTranslate({
  messageId,
  preferredLang,
}: {
  messageId: string;
  preferredLang: string;
}) {
  const [languages, setLanguages] = useState<TranslateLanguage[]>([]);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let alive = true;
    loadLanguages().then((list) => {
      if (!alive) return;
      setLanguages(list);
      if (list.length) setTarget(pickDefault(list, preferredLang));
    });
    return () => {
      alive = false;
    };
  }, [preferredLang]);

  if (!languages.length) return null;

  const nameOf = (code?: string) =>
    languages.find((l) => l.code === code)?.name || code || "";

  async function translate(lang: string) {
    setTarget(lang);
    window.localStorage.setItem(LAST_LANG_KEY, lang);
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/messages/${encodeURIComponent(messageId)}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetLang: lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Translation failed");
      setResult(data as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed");
    } finally {
      setBusy(false);
    }
  }

  const select = (
    <select
      value={target}
      onChange={(e) => (result ? translate(e.target.value) : setTarget(e.target.value))}
      disabled={busy}
      aria-label="Translate to"
      className="bg-transparent border rounded px-1.5 py-0.5 text-[12px]"
      style={{ borderColor: "var(--env-card-border)" }}
    >
      {languages.map((l) => (
        <option key={l.code} value={l.code}>
          {l.name}
        </option>
      ))}
    </select>
  );

  return (
    <div className="mb-3 text-[12.5px]">
      {!result ? (
        <div className="flex flex-wrap items-center gap-2 text-[var(--env-muted)]">
          <button
            type="button"
            onClick={() => translate(target)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--env-text,inherit)] hover:underline disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Languages className="h-3.5 w-3.5" />}
            {busy ? "Translating…" : "Translate to"}
          </button>
          {select}
          {error && <span className="text-red-600 dark:text-red-400">{error}</span>}
        </div>
      ) : (
        <div
          className="rounded-lg border p-3"
          style={{ borderColor: "var(--env-card-border)" }}
        >
          <div className="flex flex-wrap items-center gap-2 text-[var(--env-muted)] mb-2">
            <Languages className="h-3.5 w-3.5" />
            <span>
              Translated
              {result.detectedLanguage ? ` from ${nameOf(result.detectedLanguage)}` : ""} to
            </span>
            {select}
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <button
              type="button"
              onClick={() => setResult(null)}
              className="ml-auto inline-flex items-center gap-1 hover:underline"
            >
              <X className="h-3.5 w-3.5" /> Show original
            </button>
          </div>
          {error && <div className="text-red-600 dark:text-red-400 mb-2">{error}</div>}
          {result.subject && (
            <div className="font-semibold text-[14px] mb-2">{result.subject}</div>
          )}
          <div className="whitespace-pre-wrap text-[14px] leading-relaxed">{result.textBody}</div>
          <div className="mt-2 text-[11.5px] text-[var(--env-muted)]">
            Machine translation on Zinq&apos;s own servers. Your email is not sent to any outside service.
          </div>
        </div>
      )}
    </div>
  );
}
