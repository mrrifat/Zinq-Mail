"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Languages, Loader2, RotateCcw, X } from "lucide-react";
import { emailTextForTranslation, type TranslateLanguage } from "@/lib/i18n/translate";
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
let betterOffered = false;
// In-memory translation cache for instant switching/re-opening within the session.
const clientTranslationCache = new Map<string, Translation>();
function loadLanguages(): Promise<TranslateLanguage[]> {
  if (!languagesPromise) {
    languagesPromise = fetch("/api/translate")
      .then((r) => (r.ok ? r.json() : { languages: [] }))
      .then((d: { languages?: TranslateLanguage[]; better?: boolean }) => {
        betterOffered = d.better === true;
        return d.languages || [];
      })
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

const TARGET_KEY = "zinq-translate-lang";
const ALWAYS_KEY = "zinq-translate-always";

function readList(key: string): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function pickTarget(list: TranslateLanguage[], preferred: string): string {
  const codes = new Set(list.map((l) => l.code));
  const uiLang = preferred?.split("-")[0]?.toLowerCase();
  const browserLang =
    typeof navigator !== "undefined" ? navigator.language?.split("-")[0]?.toLowerCase() : undefined;
  const candidates = [
    window.localStorage.getItem(TARGET_KEY),
    uiLang && uiLang !== "en" ? uiLang : undefined,
    browserLang,
    uiLang,
    "en",
  ];
  return candidates.find((c): c is string => !!c && codes.has(c)) || list[0]?.code || "en";
}

type Phase = "idle" | "offer" | "loading" | "done" | "error";

interface Translation {
  subject: string;
  textBody: string;
  htmlBody?: string;
  detectedLanguage?: string;
  targetLang: string;
  quality?: "better";
}

type BetterState = { status: "working"; percent: number } | { status: "busy" | "too_long" } | null;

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
 * LibreTranslate server, so the email never leaves Zinq.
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
  const [always, setAlways] = useState<string[]>([]);
  const [better, setBetter] = useState<BetterState>(null);
  // Counts up to stop an older "Better translation" when the email or language changes.
  const betterRun = useRef(0);
  const tr = useTranslations("reader");

  const nameOf = useCallback(
    (code?: string) => languages.find((l) => l.code === code)?.name || code || "",
    [languages]
  );

  const translate = useCallback(
    async (lang: string, sourceOverride?: string) => {
      betterRun.current++;
      setBetter(null);
      setTarget(lang);
      window.localStorage.setItem(TARGET_KEY, lang);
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
      const src = sourceOverride || sourceRef.current;
      try {
        const inBrowser = (allowDownload: boolean, ms: number): Promise<Translation | null> =>
          withTimeout(
            translateEmailInBrowser({
              subject: subject || "",
              textBody: emailTextForTranslation(textBody, htmlBody),
              htmlBody: htmlBody?.trim() ? htmlBody : undefined,
              sourceLang: src || undefined,
              targetLang: lang,
              allowDownload,
            }),
            ms
          );
        const onServer = async (): Promise<Translation | null> => {
          const res = await fetch(`/api/messages/${encodeURIComponent(messageId)}/translate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              targetLang: lang,
              ...(src && src !== "auto" ? { sourceLang: src } : {}),
            }),
          });
          return res.ok ? ((await res.json()) as Translation) : null;
        };

        // The browser when its language pack is already here, then Zinq's own server,
        // then the browser with a download (also the only way for encrypted mailboxes).
        const t =
          (await inBrowser(false, 5_000)) ??
          (await onServer().catch(() => null)) ??
          (await inBrowser(true, 60_000));
        if (!t) throw new Error("Translation failed");
        clientTranslationCache.set(cacheKey, t);
        setResult(t);
        if (t.detectedLanguage && t.detectedLanguage !== "auto") {
          sourceRef.current = t.detectedLanguage;
          setSource(t.detectedLanguage);
        }
        setPhase("done");
      } catch {
        setPhase("error");
      }
    },
    [messageId, subject, textBody, htmlBody]
  );

  /** The quick translation stays on screen while the server works on a stronger one. */
  const improve = async () => {
    const run = ++betterRun.current;
    const lang = target;
    const src = sourceRef.current;
    setBetter({ status: "working", percent: 0 });
    try {
      while (run === betterRun.current) {
        const res = await fetch(`/api/messages/${encodeURIComponent(messageId)}/translate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetLang: lang, quality: "better", ...(src && src !== "auto" ? { sourceLang: src } : {}) }),
        });
        if (run !== betterRun.current) return;
        if (res.status === 202) {
          const p = (await res.json()) as { done: number; total: number };
          setBetter({ status: "working", percent: p.total ? Math.min(99, Math.round((100 * p.done) / p.total)) : 0 });
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }
        if (!res.ok) {
          setBetter({ status: res.status === 413 ? "too_long" : "busy" });
          return;
        }
        const done = (await res.json()) as Translation;
        if (run !== betterRun.current) return;
        clientTranslationCache.set(`${messageId}:${lang}`, done);
        setResult(done);
        setBetter(null);
        return;
      }
    } catch {
      if (run === betterRun.current) setBetter({ status: "busy" });
    }
  };

  useEffect(
    () => () => {
      betterRun.current++;
      setBetter(null);
    },
    [messageId]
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
      const alwaysList = readList(ALWAYS_KEY);
      setAlways(alwaysList);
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
        const uiLang = preferredLang?.split("-")[0]?.toLowerCase();
        const browserLang = navigator.language?.split("-")[0]?.toLowerCase();
        const isNativeLang =
          Boolean(uiLang) && d.language === uiLang && (!browserLang || d.language === browserLang);
        if (isNativeLang && !alwaysList.includes(d.language)) return;
        sourceRef.current = d.language;
        setSource(d.language);
        if (alwaysList.includes(d.language)) void translate(tgt, d.language);
        else setPhase("offer");
      } catch {
        /* no banner */
      }
    });
    return () => {
      alive = false;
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

  const toggleAlways = () => {
    if (!source) return;
    const next = always.includes(source) ? always.filter((c) => c !== source) : [...always, source];
    setAlways(next);
    window.localStorage.setItem(ALWAYS_KEY, JSON.stringify(next));
  };

  const translatedView = phase === "done" && result && !showOriginal;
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
          {phase === "loading" ? (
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
                <LanguageMenu languages={languages} value={target} onPick={translate} exclude={source} />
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
                    toggleAlways();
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
                    <LanguageMenu languages={languages} value={target} onPick={translate} exclude={source} />
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-[var(--env-muted)]">
                {betterOffered && !showOriginal && result.quality !== "better" && (
                  <>
                    {better?.status === "working" ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                        {tr("betterWorking", { percent: better.percent })}
                      </span>
                    ) : better?.status === "too_long" ? (
                      <span>{tr("betterTooLong")}</span>
                    ) : (
                      <>
                        {better?.status === "busy" && <span>{tr("betterBusy")}</span>}
                        <button
                          type="button"
                          onClick={() => void improve()}
                          title={tr("betterHint")}
                          className="font-semibold text-[var(--env-accent-ink,var(--env-accent))] hover:underline cursor-pointer"
                        >
                          {tr("betterTranslation")}
                        </button>
                      </>
                    )}
                    <span aria-hidden>·</span>
                  </>
                )}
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
                      onClick={toggleAlways}
                      className="inline-flex items-center gap-1 hover:text-inherit hover:underline cursor-pointer"
                    >
                      {always.includes(source) && <Check className="h-3.5 w-3.5 text-[var(--env-accent)]" />}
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
        className={phase === "loading" ? "opacity-40 transition-opacity" : "transition-opacity"}
        aria-busy={phase === "loading"}
      >
        <EmailBody
          htmlBody={translatedView ? result.htmlBody || "" : htmlBody}
          textBody={translatedView ? result.textBody : textBody}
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
