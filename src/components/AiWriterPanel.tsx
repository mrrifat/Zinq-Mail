"use client";

import React, { useEffect, useState } from "react";
import { PenLine, X } from "lucide-react";
import { quoteStart } from "@/lib/mail/quote";
import { sendRequest } from "@/lib/client-request";

/**
 * "Help me write" panel inside the compose window. Writes a new email or a
 * reply from a short note, or rewrites what the person already typed. The
 * signature and the quoted earlier email are never sent for rewriting and are
 * always kept as they are.
 */

export type AiWriterStatus = { available: boolean; enabled: boolean; limited: boolean };

/** Splits the compose body into what the person wrote and the rest (signature, quote). */
export function splitComposeBody(body: string): { own: string; tail: string } {
  let cut = -1;
  const sig = body.startsWith("--\n") ? 0 : body.indexOf("\n\n--\n");
  for (const i of [sig, quoteStart(body)]) {
    if (i !== -1 && (cut === -1 || i < cut)) cut = i;
  }
  if (cut === -1) return { own: body, tail: "" };
  // Keep the blank lines before the signature or quote with the tail.
  while (cut > 0 && body[cut - 1] === "\n") cut--;
  return { own: body.slice(0, cut), tail: body.slice(cut) };
}

function quotedPart(tail: string): string {
  const i = quoteStart(tail);
  return i === -1 ? "" : tail.slice(i);
}

const TONES: Array<{ id: "friendly" | "professional" | "short"; label: string }> = [
  { id: "friendly", label: "Friendly" },
  { id: "professional", label: "Professional" },
  { id: "short", label: "Short" },
];

const REWRITES: Array<{ id: "improve" | "shorter" | "formal" | "friendly" | "fix"; label: string }> = [
  { id: "improve", label: "Improve" },
  { id: "shorter", label: "Shorter" },
  { id: "formal", label: "More formal" },
  { id: "friendly", label: "Friendlier" },
  { id: "fix", label: "Fix spelling" },
];

export function useAiWriterStatus(): [AiWriterStatus | null, (s: AiWriterStatus) => void] {
  const [status, setStatus] = useState<AiWriterStatus | null>(null);
  useEffect(() => {
    fetch("/api/ai/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setStatus({
            available: Boolean(d.available),
            enabled: Boolean(d.enabled),
            limited: Boolean(d.limited),
          });
        }
      })
      .catch(() => {});
  }, []);
  return [status, setStatus];
}

export function AiWriterPanel({
  status,
  onStatusChange,
  body,
  subject,
  isReply,
  onApply,
  onClose,
  note,
  onNoteChange,
  undo,
  onUndoChange,
}: {
  note: string;
  onNoteChange: (v: string) => void;
  undo: { body: string; subject: string } | null;
  onUndoChange: (v: { body: string; subject: string } | null) => void;
  status: AiWriterStatus;
  onStatusChange: (s: AiWriterStatus) => void;
  body: string;
  subject: string;
  isReply: boolean;
  onApply: (next: { body: string; subject?: string }) => void;
  onClose: () => void;
}) {
  const [tone, setTone] = useState<"friendly" | "professional" | "short">("friendly");
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");
  const [turningOn, setTurningOn] = useState(false);

  const { own, tail } = splitComposeBody(body);
  const hasOwnText = own.trim().length > 1;

  async function turnOn() {
    setTurningOn(true);
    setError("");
    try {
      const res = await sendRequest("/api/settings/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aiAssist: true }),
      });
      if (res.ok) onStatusChange({ ...status, enabled: true });
      else setError("Couldn't turn it on. Please try again.");
    } finally {
      setTurningOn(false);
    }
  }

  async function run(payload: Record<string, unknown>, label: string) {
    setBusy(label);
    setError("");
    try {
      const res = await sendRequest("/api/ai/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        body?: string;
        subject?: string;
        error?: string;
        reason?: string;
      };
      if (!res.ok || !data.body) {
        if (data.reason === "not_opted_in") onStatusChange({ ...status, enabled: false });
        setError(data.error || "The writer couldn't answer just now. Please try again.");
        return;
      }
      onUndoChange({ body, subject });
      const nextOwn = data.body.trim();
      onApply({
        body: tail ? `${nextOwn}${tail.startsWith("\n") ? "" : "\n\n"}${tail}` : nextOwn,
        subject: !subject.trim() && data.subject ? data.subject : undefined,
      });
    } catch {
      setError("The writer couldn't answer just now. Please try again.");
    } finally {
      setBusy("");
    }
  }

  const chip =
    "h-8 px-3 rounded-md border text-[13px] font-medium transition cursor-pointer disabled:opacity-50 disabled:cursor-default";

  return (
    <div
      style={{ borderColor: "var(--env-card-border)" }}
      className="px-4 py-3 border-t bg-[var(--env-card-bg)] space-y-2.5"
      role="region"
      aria-label="Help me write"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          <PenLine className="h-4 w-4 text-[var(--env-muted)]" aria-hidden />
          {isReply ? "Help me reply" : "Help me write"}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
          title="Close writer"
          aria-label="Close writer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!status.enabled ? (
        <div className="space-y-2">
          <p className="text-[13px] text-[var(--env-muted)] leading-relaxed">
            The writer uses AI. When you use it, your note and the email you are replying to are
            sent to our AI provider, which does not train on them.
          </p>
          <button
            type="button"
            disabled={turningOn}
            onClick={() => void turnOn()}
            style={{ borderColor: "var(--env-card-border)" }}
            className={`${chip} hover:bg-[var(--env-row-hover)]`}
          >
            {turningOn ? "Turning on..." : "Turn on AI help"}
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && note.trim().length >= 3 && !busy) {
                  e.preventDefault();
                  void run(
                    {
                      mode: "write",
                      instruction: note,
                      tone,
                      subject,
                      replyContext: isReply ? quotedPart(tail) : "",
                      currentDraft: own,
                    },
                    "write"
                  );
                }
              }}
              rows={2}
              maxLength={1000}
              placeholder={
                isReply
                  ? "What do you want to say? For example: say yes, Thursday works, ask for the agenda"
                  : "What is this email about? For example: ask Sam for the March invoice"
              }
              aria-label="What should the email say"
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex-1 min-h-[44px] rounded-md border px-3 py-2 text-[13px] resize-none focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/30"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="radiogroup"
              aria-label="Tone"
              style={{ borderColor: "var(--env-card-border)" }}
              className="inline-flex rounded-md border p-0.5"
            >
              {TONES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={tone === t.id}
                  onClick={() => setTone(t.id)}
                  className={`h-7 px-2.5 rounded text-[12px] font-medium cursor-pointer transition ${
                    tone === t.id
                      ? "bg-[var(--env-row-hover)] text-current"
                      : "text-[var(--env-muted)] hover:text-current"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={Boolean(busy) || note.trim().length < 3}
              onClick={() =>
                void run(
                  {
                    mode: "write",
                    instruction: note,
                    tone,
                    subject,
                    replyContext: isReply ? quotedPart(tail) : "",
                    currentDraft: own,
                  },
                  "write"
                )
              }
              style={{ borderColor: "var(--env-card-border)" }}
              className={`${chip} hover:bg-[var(--env-row-hover)]`}
            >
              {busy === "write" ? "Writing..." : hasOwnText ? "Write again" : "Write"}
            </button>
          </div>

          {hasOwnText && (
            <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
              <span className="text-[12px] text-[var(--env-muted)] mr-1 shrink-0">Rewrite:</span>
              {REWRITES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void run({ mode: "rewrite", text: own, action: r.id }, r.id)}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className={`${chip} h-7 px-2.5 text-[12px] shrink-0 hover:bg-[var(--env-row-hover)]`}
                >
                  {busy === r.id ? "Working..." : r.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 min-h-[20px]">
            <p className="text-[12px] text-[var(--env-muted)]">
              {error ? (
                <span className="text-red-600 dark:text-red-400">{error}</span>
              ) : status.limited ? (
                "You've reached today's AI limit. Please try again tomorrow."
              ) : (
                "Check the text before you send it. AI can make mistakes."
              )}
            </p>
            {undo && !busy && (
              <button
                type="button"
                onClick={() => {
                  onApply({ body: undo.body, subject: undo.subject });
                  onUndoChange(null);
                }}
                className="text-[12px] font-medium underline underline-offset-2 hover:no-underline cursor-pointer shrink-0"
              >
                Undo
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
