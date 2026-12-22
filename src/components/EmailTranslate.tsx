"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Languages, Loader2, RotateCcw, X } from "lucide-react";
import { emailTextForTranslation, type PartialTranslation, type TranslateLanguage } from "@/lib/i18n/translate";
import { detectLanguageInBrowser, translateEmailInBrowser } from "@/lib/i18n/browser-translate";
import { EmailBody } from "./EmailBody";
import { OneTimeCodeCard } from "./OneTimeCodeCard";
import type { ThemeId } from "@/lib/themes";

/** Toolbar "Translate" button: window.dispatchEvent(new CustomEvent(TRANSLATE_EVENT, { detail: messageId })) */
export const TRANSLATE_EVENT = "zinq:translate";

const SUBJECT_EVENT = "zinq:translated-subject";

/** The open email's subject, switched to its translation while the body is translated. */
export function TranslatedSubject({ messageId, subject }: { messageId: string; subject: string }) {
  const [translated, setTranslated] = useState<{ id: string; subject: string } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; subject: string | null }>).detail;
      if (d.id === messageId) setTranslated(d.subject ? { id: d.id, subject: d.subject } : null);
    };
    window.addEventListener(SUBJECT_EVENT, on);
    return () => window.removeEventListener(SUBJECT_EVENT, on);
  }, [messageId]);
  return <>{translated?.id === messageId ? translated.subject : subject}</>;
}

// One request per page load for the language list, shared by every message.
let languagesPromise: Promise<TranslateLanguage[]> | null = null;
// In-memory translation cache for instant switching/re-opening within the session.
const clientTranslationCache = new Map<string, Translation>();
function loadLanguages(): Promise<TranslateLanguage[]> {
  if (!languagesPromise) {
    languagesPromise = fetch("/api/translate")
      .then((r) => (r.ok ? r.json() : { languages: [] }))
      .then((d: { languages?: TranslateLanguage[] }) => d.languages || [])
      .catch(() => []);
  }
  return languagesPromise;
}

/** The result, or null when it fails or takes longer than `ms`. */
function withTimeout<T>(work: Promise<T | null>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    work
      .catch(() => null)
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      });
  });
}

/** The language picked in the bar, kept only while the app's own language stays the same: "es>fr". */
const TARGET_KEY = "zinq-translate-lang";
const ALWAYS_KEY = "zinq-translate-always";
/** Languages the reader switched automatic translation off for. */
const NEVER_KEY = "zinq-translate-never";
/** Below this the language is a guess, so the bar asks first. */
const AUTO_CONFIDENCE = 80;

function readList(key: string): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const baseLang = (code?: string) => code?.split("-")[0]?.toLowerCase() || "";

/** The app's language, unless the reader picked another one for translations. */
function pickTarget(list: TranslateLanguage[], preferred: string): string {
  const codes = new Set(list.map((l) => l.code));
  const uiLang = baseLang(preferred);
  const [pickedFor, picked] = (window.localStorage.getItem(TARGET_KEY) || "").split(">");
  const candidates = [pickedFor === uiLang ? picked : undefined, uiLang, baseLang(navigator.language), "en"];
  return candidates.find((c): c is string => !!c && codes.has(c)) || list[0]?.code || "en";
}

/** Mail in the app's language or one of the browser's languages is not translated unasked. */
function readsLanguage(code: string, preferred: string): boolean {
  return [preferred, ...(navigator.languages || [navigator.language])].some((l) => baseLang(l) === code);
}

type Phase = "idle" | "offer" | "loading" | "done" | "error";

interface Translation {
  subject: string;
  textBody: string;
  htmlBody?: string;
  detectedLanguage?: string;
  targetLang: string;
}

/** A translation still being written, with some paragraphs in the original language. */
type Progress = { percent: number } & Partial<PartialTranslation>;

/** How long to wait with nothing translated to show yet. */
const QUEUE_PATIENCE_MS = 60_000;

const bannerStyle: React.CSSProperties = {
  // Quiet, like the rest of the reading pane: copper is kept for Send.
  background: "var(--env-card-bg)",
  borderColor: "var(--env-card-border)",
};

function LanguageMenu({
  languages,
  value,
  onPick,
  disabled,
  exclude,
}: {
  languages: TranslateLanguage[];
  value: string;
  onPick: (code: string) => void;
  disabled?: boolean;
  exclude?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const current = languages.find((l) => l.code === value)?.name || value;
  return (
    <div className="relative inline-block" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-[var(--env-accent-ink,var(--env-accent))] hover:bg-[var(--env-accent-soft)] transition disabled:opacity-60 cursor-pointer"
      >
        {current}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="listbox"
          style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
          className="absolute left-0 top-full z-50 mt-1.5 w-52 max-h-72 overflow-y-auto rounded-lg border p-1 shadow-[0_8px_24px_rgba(17,24,39,0.12)]"
        >
          <div className="px-2.5 pb-1 pt-0.5 text-[12px] font-medium text-[var(--env-muted)]">
            Translate to
          </div>
          {languages
            .filter((l) => l.code !== exclude)
            .map((l) => (
              <button
                key={l.code}
                type="button"
                role="option"
                aria-selected={l.code === value}
                onClick={() => {
                  setOpen(false);
                  onPick(l.code);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                {l.name}
                {l.code === value && <Check className="h-3.5 w-3.5 text-[var(--env-accent)]" />}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/**
 * An email body with built-in translation: a slim banner offers to
 * translate mail written in another language, and the translation replaces
 * the body in place with its formatting kept. Translation runs on Zinq's own
 * translation server, so the email never leaves Zinq.
 */
export function TranslatableEmailBody({
  messageId,
  subject,
  htmlBody,
  textBody,
  isDark,
  themeId,
  preferredLang,
  detect,
  autoShowRemote,
  onAlwaysShowRemote,
  blockTrackers,
  warnTrackedLinks,
  onStopWarningTrackedLinks,
}: {
  messageId: string;
  subject?: string;
  htmlBody: string;
  textBody: string;
  isDark: boolean;
  themeId?: ThemeId;
  preferredLang: string;
  /** Look up the email's language and offer to translate (the open message). */
  detect: boolean;
  autoShowRemote?: boolean;
  onAlwaysShowRemote?: () => void;
  blockTrackers?: boolean;
  warnTrackedLinks?: boolean;
  onStopWarningTrackedLinks?: () => void;
}) {
  const [languages, setLanguages] = useState<TranslateLanguage[]>([]);
  const [target, setTarget] = useState("");
  const [source, setSource] = useState("");
  const sourceRef = useRef("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<Translation | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  // The quick text is on screen and the stronger model is still replacing it.
  const [improving, setImproving] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  // Counts up to stop an older translation when the email or language changes.
  const runRef = useRef(0);

  const nameOf = useCallback(
    (code?: string) => languages.find((l) => l.code === code)?.name || code || "",
    [languages]
  );

  const translate = useCallback(
    async (lang: string, auto = false) => {
      const run = ++runRef.current;
      setProgress(null);
      setImproving(false);
      setTarget(lang);
      setShowOriginal(false);
      const cacheKey = `${messageId}:${lang}`;
      const cached = clientTranslationCache.get(cacheKey);
      if (cached) {
        setResult(cached);
        if (cached.detectedLanguage && cached.detectedLanguage !== "auto") {
          sourceRef.current = cached.detectedLanguage;
          setSource(cached.detectedLanguage);
        }
        setPhase("done");
        return;
      }

      setPhase("loading");
      const src = sourceRef.current;
      try {
        const ask = (quality: "better" | "fast") =>
          fetch(`/api/messages/${encodeURIComponent(messageId)}/translate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              targetLang: lang,
              quality,
              ...(src && src !== "auto" ? { sourceLang: src } : {}),
            }),
          });
        // Our strongest model takes a while, so its paragraphs are shown as they are written.
        const best = async (): Promise<Translation | null> => {
          const started = Date.now();
          while (run === runRef.current) {
            const res = await ask("better");
            if (res.status !== 202) return res.ok ? ((await res.json()) as Translation) : null;
            const p = (await res.json()) as { done: number; total: number; partial?: PartialTranslation };
            if (run !== runRef.current) return null;
            if (p.partial?.complete) {
              const { subject: title, htmlBody: html, textBody: text, detectedLanguage } = p.partial;
              setResult({ subject: title || subject || "", htmlBody: html, textBody: text || "", detectedLanguage, targetLang: lang });
              if (detectedLanguage && detectedLanguage !== "auto") {
                sourceRef.current = detectedLanguage;
                setSource(detectedLanguage);
              }
              setImproving(true);
              setPhase("done");
            } else if (!p.total && Date.now() - started > QUEUE_PATIENCE_MS) return null;
            setProgress({
              percent: p.total ? Math.min(99, Math.round((100 * p.done) / p.total)) : 0,
              ...p.partial,
            });
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
          return null;
        };
        const quick = async (): Promise<Translation | null> => {
          const res = await ask("fast");
          return res.ok ? ((await res.json()) as Translation) : null;
        };
        const inBrowser = () =>
          withTimeout<Translation>(
            translateEmailInBrowser({
              subject: subject || "",
              textBody: emailTextForTranslation(textBody, htmlBody),
              htmlBody: htmlBody?.trim() ? htmlBody : undefined,
              sourceLang: src || undefined,
              targetLang: lang,
              // A download may take minutes and needs a click.
              allowDownload: !auto,
            }),
            60_000
          );

        // The next one only when the one before is busy, fails or can't take this email.
        // Encrypted mailboxes always end up in the browser: the server can't read them.
        let t = await best().catch(() => null);
        for (const next of [quick, inBrowser]) {
          if (t || run !== runRef.current) break;
          t = await next().catch(() => null);
        }
        if (run !== runRef.current) return;
        if (!t) throw new Error("Translation failed");
        clientTranslationCache.set(cacheKey, t);
        setResult(t);
        if (t.detectedLanguage && t.detectedLanguage !== "auto") {
          sourceRef.current = t.detectedLanguage;
          setSource(t.detectedLanguage);
        }
        setImproving(false);
        setPhase("done");
      } catch {
        if (run !== runRef.current) return;
        setImproving(false);
        // Nobody asked for this one, so offer it instead of showing an error.
        setPhase(auto ? "offer" : "error");
      }
    },
    [messageId, subject, textBody, htmlBody]
  );

  // Load languages, then detect language locally (or via server fallback).
  useEffect(() => {
    let alive = true;
    sourceRef.current = "";
    loadLanguages().then(async (list) => {
      if (!alive || !list.length) return;
      setLanguages(list);
      const tgt = pickTarget(list, preferredLang);
      setTarget(tgt);
      if (!detect) return;
      try {
        const sample = `${subject || ""}\n${emailTextForTranslation(textBody, htmlBody)}`;
        let d = await detectLanguageInBrowser(sample);
        if (!d) {
          const res = await fetch(`/api/messages/${encodeURIComponent(messageId)}/translate`);
          const data = (await res.json()) as { detected?: { language: string; confidence: number } | null };
          d = data.detected ?? (await detectLanguageInBrowser(sample, true));
        }
        if (!alive || !d || d.confidence < 60 || d.language === tgt) return;
        if (!list.some((l) => l.code === d.language)) return;
        const asked = readList(ALWAYS_KEY).includes(d.language);
        const reads = readsLanguage(d.language, preferredLang);
        const auto = asked || (!reads && !readList(NEVER_KEY).includes(d.language));
        if (!auto && d.language === baseLang(preferredLang)) return;
        setAutomatic(auto);
        sourceRef.current = d.language;
        setSource(d.language);
        if (auto && (asked || d.confidence >= AUTO_CONFIDENCE)) void translate(tgt, true);
        else setPhase("offer");
      } catch {
        /* no banner */
      }
    });
    return () => {
      alive = false;
      // Another email or app language: stop the running translation and start clean.
      runRef.current++;
      setPhase("idle");
      setResult(null);
      setImproving(false);
    };
  }, [messageId, subject, textBody, htmlBody, preferredLang, detect, translate]);

  // Toolbar "Translate" button.
  useEffect(() => {
    const onEvent = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== messageId || !languages.length) return;
      if (phase === "done") setShowOriginal((v) => !v);
      else if (phase !== "loading") void translate(target);
    };
    window.addEventListener(TRANSLATE_EVENT, onEvent);
    return () => window.removeEventListener(TRANSLATE_EVENT, onEvent);
  }, [messageId, languages.length, phase, target, translate]);

  /** Turn automatic translation of this email's language on or off. */
  const setAuto = (on: boolean) => {
    if (!source) return;
    const save = (key: string, include: boolean) => {
      const rest = readList(key).filter((c) => c !== source);
      window.localStorage.setItem(key, JSON.stringify(include ? [...rest, source] : rest));
    };
    save(ALWAYS_KEY, on);
    save(NEVER_KEY, !on);
    setAutomatic(on);
  };

  const pickLanguage = (lang: string) => {
    window.localStorage.setItem(TARGET_KEY, `${baseLang(preferredLang)}>${lang}`);
    void translate(lang);
  };

  const translatedView = phase === "done" && result && !showOriginal;
  const partial = phase === "loading" && (progress?.htmlBody || progress?.textBody) ? progress : null;
  const shown = translatedView ? result : partial;
  const subjectShown = translatedView ? result.subject || null : null;

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(SUBJECT_EVENT, { detail: { id: messageId, subject: subjectShown } }));
  }, [messageId, subjectShown]);
  useEffect(
    () => () => {
      window.dispatchEvent(new CustomEvent(SUBJECT_EVENT, { detail: { id: messageId, subject: null } }));
    },
    [messageId]
  );
  const fromName = nameOf(source);

  let banner: React.ReactNode = null;
  if (phase === "offer" || phase === "loading" || phase === "error" || phase === "done") {
    banner = (
      <div
        style={bannerStyle}
        className="mb-3 flex items-center gap-2.5 rounded-lg border px-3 py-2 text-[12.5px]"
        role="status"
      >
        <span className="shrink-0 text-[var(--env-muted)]">
          {phase === "loading" || improving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Languages className="h-4 w-4" aria-hidden />
          )}
        </span>

        <div className="min-w-0 flex-1">
          {phase === "offer" && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <div className="flex flex-wrap items-center gap-x-1">
                <span>
                  This email is in <strong className="font-semibold">{fromName}</strong>.
                </span>
                <span className="text-[var(--env-muted)]">Translate to</span>
                <LanguageMenu languages={languages} value={target} onPick={pickLanguage} exclude={source} />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => translate(target)}
                  className="inline-flex h-7 items-center rounded-md border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-2.5 text-[12px] font-medium transition hover:bg-[var(--env-row-hover)] cursor-pointer"
                >
                  Translate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuto(true);
                    void translate(target);
                  }}
                  className="inline-flex h-7 items-center rounded-md px-2 text-[12px] font-medium text-[var(--env-muted)] transition hover:bg-[var(--env-row-hover)] hover:text-inherit cursor-pointer"
                >
                  Always translate {fromName}
                </button>
              </div>
            </div>
          )}

          {phase === "loading" && (
            <div className="leading-6">
              Translating{fromName ? ` from ${fromName}` : ""} to{" "}
              <strong className="font-semibold">{nameOf(target)}</strong>…
              {progress && progress.percent > 0 && (
                <span className="ml-1 tabular-nums text-[var(--env-muted)]">{progress.percent}%</span>
              )}
            </div>
          )}

          {phase === "error" && (
            <div className="flex flex-wrap items-center gap-x-3 leading-6">
              <span>Translation isn&apos;t available right now.</span>
              <button
                type="button"
                onClick={() => translate(target)}
                className="inline-flex items-center gap-1 font-semibold text-[var(--env-accent-ink,var(--env-accent))] hover:underline cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Try again
              </button>
            </div>
          )}

          {phase === "done" && result && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="flex flex-wrap items-center gap-x-1">
                {showOriginal ? (
                  <span>
                    Showing the original{fromName ? ` in ${fromName}` : ""}.
                  </span>
                ) : (
                  <>
                    <span>Translated{fromName ? ` from ${fromName}` : ""} to</span>
                    <LanguageMenu languages={languages} value={target} onPick={pickLanguage} exclude={source} />
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-[var(--env-muted)]">
                <button
                  type="button"
                  onClick={() => setShowOriginal((v) => !v)}
                  className="font-semibold text-[var(--env-accent-ink,var(--env-accent))] hover:underline cursor-pointer"
                >
                  {showOriginal ? "Show translation" : "Show original"}
                </button>
                {source && (
                  <>
                    <span aria-hidden>·</span>
                    <button
                      type="button"
                      onClick={() => setAuto(!automatic)}
                      aria-pressed={automatic}
                      className="inline-flex items-center gap-1 hover:text-inherit hover:underline cursor-pointer"
                    >
                      {automatic && <Check className="h-3.5 w-3.5 text-[var(--env-accent)]" />}
                      Always translate {fromName}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {(phase === "offer" || phase === "error") && (
          <button
            type="button"
            onClick={() => setPhase("idle")}
            className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--env-muted)] transition hover:bg-[var(--env-row-hover)] hover:text-inherit cursor-pointer"
            title="Dismiss"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      {banner}
      <OneTimeCodeCard subject={subject} textBody={textBody} htmlBody={htmlBody} />
      <div
        className={phase === "loading" && !partial ? "opacity-40 transition-opacity" : "transition-opacity"}
        aria-busy={phase === "loading"}
      >
        <EmailBody
          messageId={messageId}
          htmlBody={shown ? shown.htmlBody || "" : htmlBody}
          textBody={shown ? shown.textBody || "" : textBody}
          isDark={isDark}
          themeId={themeId}
          autoShowRemote={autoShowRemote}
          onAlwaysShowRemote={onAlwaysShowRemote}
          blockTrackers={blockTrackers}
          warnTrackedLinks={warnTrackedLinks}
          onStopWarningTrackedLinks={onStopWarningTrackedLinks}
        />
      </div>
    </>
  );
}
