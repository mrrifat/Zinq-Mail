"use client";

import React, { useEffect, useRef, useState } from "react";
import { Star, Users, Clock, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { mayAcceptSuggestion } from "@/lib/mail/recipient-suggest";
import { parseRecipients, recipientAddress, splitRecipients } from "@/lib/mail/recipients";

interface Suggestion {
  email: string;
  name: string;
  source: "contact" | "directory" | "recent" | "group";
  is_favorite?: number;
  /** A contact group: every address it fills in. */
  members?: string[];
}

interface EmailAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  /** Puts the cursor here when the field appears, without opening the suggestions. */
  focusOnMount?: boolean;
}

export function EmailAutocompleteInput({
  value,
  onChange,
  placeholder,
  className,
  ariaLabel,
  focusOnMount = false,
}: EmailAutocompleteInputProps) {
  const t = useTranslations("compose");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const quietFocusRef = useRef(false);
  // True once the arrow keys moved through the current list.
  const choseWithArrowsRef = useRef(false);

  useEffect(() => {
    if (!focusOnMount) return;
    quietFocusRef.current = true;
    inputRef.current?.focus();
    quietFocusRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const abortRef = useRef<AbortController | null>(null);

  // Extract the current token after the last comma/semicolon
  const parts = splitRecipients(value);
  const currentToken = (parts[parts.length - 1] || "").trim();

  useEffect(() => {
    if (!open && !currentToken) return;
    const timer = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const res = await fetch(
          `/api/contacts?autocomplete=1&q=${encodeURIComponent(currentToken)}`,
          { signal: ctrl.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: Suggestion[] };
        const existing = new Set(
          parts
            .slice(0, -1)
            .map((p) => p.trim().toLowerCase())
            .filter(Boolean)
        );
        const filtered = (data.suggestions || []).filter(
          (s) => !existing.has(s.email.toLowerCase())
        );
        setSuggestions(filtered);
        setActiveIndex(0);
        choseWithArrowsRef.current = false;
      } catch {
        // Ignore aborted requests
      }
    }, 120);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentToken, open]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Forgets the list as well, so an answer still on its way can't bring it back
  // over the next field, and old names never show for the next recipient.
  function closeSuggestions() {
    abortRef.current?.abort();
    setOpen(false);
    setSuggestions([]);
    choseWithArrowsRef.current = false;
  }

  function selectSuggestion(s: Suggestion) {
    const prefix = parts.slice(0, -1).map((p) => p.trim()).filter(Boolean);
    const picked = s.source === "group" ? s.members || [] : [s.email];
    const have = new Set(prefix.map((p) => p.toLowerCase()));
    const next = [...prefix, ...picked.filter((e) => !have.has(e.toLowerCase()))].join(", ") + ", ";
    onChange(next);
    closeSuggestions();
  }

  // Finished addresses show as chips; the box holds only the one being typed.
  const chips = parts.slice(0, -1).map((p) => p.trim()).filter(Boolean);
  const chipPrefix = chips.length ? `${chips.join(", ")}, ` : "";
  const typing = (parts[parts.length - 1] || "").replace(/^\s+/, "");
  const setTyping = (next: string) => onChange(chipPrefix + next);
  const removeChip = (i: number) => {
    const rest = chips.filter((_, j) => j !== i);
    onChange((rest.length ? `${rest.join(", ")}, ` : "") + typing);
  };
  const looksLikeEmail = (s: string) => Boolean(recipientAddress(s));

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !typing && chips.length) {
      e.preventDefault();
      removeChip(chips.length - 1);
      return;
    }
    const suggestionWins =
      open && suggestions[activeIndex] && mayAcceptSuggestion(currentToken, suggestions[activeIndex], choseWithArrowsRef.current);
    if ((e.key === " " || (e.key === "Enter" && !suggestionWins)) && looksLikeEmail(typing)) {
      e.preventDefault();
      setTyping(`${typing.trim()}, `);
      closeSuggestions();
      return;
    }
    if (!open || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      choseWithArrowsRef.current = true;
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      choseWithArrowsRef.current = true;
      setActiveIndex(
        (prev) => (prev - 1 + suggestions.length) % suggestions.length
      );
    } else if (e.key === "Enter" || e.key === "Tab") {
      const picked = suggestions[activeIndex];
      if (picked && mayAcceptSuggestion(currentToken, picked, choseWithArrowsRef.current)) {
        e.preventDefault();
        selectSuggestion(picked);
      } else {
        closeSuggestions();
      }
    } else if (e.key === "Escape") {
      closeSuggestions();
    }
  }

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0 flex flex-wrap items-center gap-1">
      {chips.map((chip, i) => (
        <span
          key={`${chip}-${i}`}
          className={`inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-[12.5px] ${
            looksLikeEmail(chip)
              ? "bg-[var(--env-row-hover)] text-[var(--env-text)]"
              : "bg-red-500/10 text-red-800 dark:text-red-300"
          }`}
          title={chip}
        >
          <span className="truncate">{chip}</span>
          <button
            type="button"
            onClick={() => removeChip(i)}
            aria-label={t("removeRecipient", { name: chip })}
            className="rounded-full p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        type="text"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        value={typing}
        aria-label={ariaLabel}
        onFocus={() => {
          if (!quietFocusRef.current) setOpen(true);
        }}
        onPaste={(e) => {
          // A pasted list (from a spreadsheet, a signature or another email) becomes chips.
          const text = e.clipboardData.getData("text/plain").replace(/[\r\t]+/g, "\n");
          const { valid, invalid } = parseRecipients(text);
          if (valid.length < 2 || typing) return;
          e.preventDefault();
          onChange(`${chipPrefix}${[...valid, ...invalid].join(", ")}, `);
          closeSuggestions();
        }}
        onBlur={() => {
          closeSuggestions();
          if (looksLikeEmail(typing)) setTyping(`${typing.trim()}, `);
        }}
        onChange={(e) => {
          setTyping(e.target.value);
          choseWithArrowsRef.current = false;
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={chips.length ? "" : placeholder}
        className={`${(className || "").replace(/\bw-full\b/, "")} min-w-[8rem] flex-1`}
        autoComplete="off"
      />
      {open && suggestions.length > 0 && (
        <div
          // Keeps the cursor in the field while the list is scrolled with the mouse.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute left-0 right-0 top-full mt-1 z-50 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[var(--env-text)] shadow-xl overflow-hidden max-h-60 overflow-y-auto"
        >
          {suggestions.map((s, idx) => (
            <button
              key={s.email}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                selectSuggestion(s);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs transition ${
                idx === activeIndex
                  ? "bg-[var(--env-row-selected)] text-[var(--env-accent-ink)]"
                  : "hover:bg-[var(--env-row-hover)] text-[var(--env-text)]"
              }`}
            >
              <div className="w-7 h-7 rounded-full bg-[var(--env-row-selected)] text-[var(--env-accent-ink)] flex items-center justify-center font-semibold text-[11px] shrink-0">
                {(s.name || s.email)[0]?.toUpperCase() || "?"}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate">
                  {s.name || s.email}
                </div>
                {s.source === "group" ? (
                  <div className="text-[11px] text-[var(--env-muted)] truncate">
                    {(s.members || []).join(", ")}
                  </div>
                ) : s.name && (
                  <div className="text-[11px] text-[var(--env-muted)] truncate font-mono">
                    {s.email}
                  </div>
                )}
              </div>
              <span className="text-[10px] text-[var(--env-muted)] flex items-center gap-1 shrink-0">
                {s.is_favorite ? (
                  <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                ) : s.source === "directory" || s.source === "group" ? (
                  <Users className="w-3 h-3" />
                ) : s.source === "recent" ? (
                  <Clock className="w-3 h-3" />
                ) : null}
                {s.source === "group" ? (s.members || []).length : s.source}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
