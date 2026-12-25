"use client";

import { useTranslations } from "next-intl";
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

const TONES: Array<{ id: "friendly" | "professional" | "short"; labelKey: string }> = [
  { id: "friendly", labelKey: "toneFriendly" },
  { id: "professional", labelKey: "toneProfessional" },
  { id: "short", labelKey: "toneShort" },
];

const REWRITES: Array<{ id: "improve" | "shorter" | "formal" | "friendly" | "fix"; labelKey: string }> = [
  { id: "improve", labelKey: "rewriteImprove" },
  { id: "shorter", labelKey: "rewriteShorter" },
  { id: "formal", labelKey: "rewriteMoreFormal" },
  { id: "friendly", labelKey: "rewriteFriendlier" },
  { id: "fix", labelKey: "rewriteFixSpelling" },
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
  const tr = useTranslations("webmail");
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
      else setError(tr("couldnTTurnItOn"));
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
        setError(data.error || tr("theWriterCouldnTAnswer"));
        return;
      }
      onUndoChange({ body, subject });
      const nextOwn = data.body.trim();
      onApply({
        body: tail ? `${nextOwn}${tail.startsWith("\n") ? "" : "\n\n"}${tail}` : nextOwn,
        subject: !subject.trim() && data.subject ? data.subject : undefined,
      });
    } catch {
      setError(tr("theWriterCouldnTAnswer"));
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
      aria-label={tr("helpMeWrite")}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          <PenLine className="h-4 w-4 text-[var(--env-muted)]" aria-hidden />
          {isReply ? tr("helpMeReply") : tr("helpMeWrite")}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
          title={tr("closeWriter")}
          aria-label={tr("closeWriter")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!status.enabled ? (
        <div className="space-y-2">
          <p className="text-[13px] text-[var(--env-muted)] leading-relaxed">{tr("theWriterUsesAiWhen")}</p>
          <button
            type="button"
            disabled={turningOn}
            onClick={() => void turnOn()}
            style={{ borderColor: "var(--env-card-border)" }}
            className={`${chip} hover:bg-[var(--env-row-hover)]`}
          >
            {turningOn ? tr("turningOn") : tr("turnOnAiHelp")}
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
                  ? tr("whatDoYouWantTo")
                  : tr("whatIsThisEmailAbout")
              }
              aria-label={tr("whatShouldTheEmailSay")}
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
              aria-label={tr("tone")}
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
                  {tr(t.labelKey)}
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
              {busy === "write" ? tr("writing") : hasOwnText ? tr("writeAgain") : tr("write")}
            </button>
          </div>

          {hasOwnText && (
            <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
              <span className="text-[12px] text-[var(--env-muted)] mr-1 shrink-0">{tr("rewrite")}</span>
              {REWRITES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void run({ mode: "rewrite", text: own, action: r.id }, r.id)}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className={`${chip} h-7 px-2.5 text-[12px] shrink-0 hover:bg-[var(--env-row-hover)]`}
                >
                  {busy === r.id ? tr("working") : tr(r.labelKey)}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 min-h-[20px]">
            <p className="text-[12px] text-[var(--env-muted)]">
              {error ? (
                <span className="text-red-600 dark:text-red-400">{error}</span>
              ) : status.limited ? (
                tr("youVeReachedTodayS")
              ) : (
                tr("checkTheTextBeforeYou")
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
              >{tr("undo")}</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
