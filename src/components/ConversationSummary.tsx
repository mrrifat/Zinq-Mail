"use client";

import { useTranslations } from "next-intl";
import React, { useEffect, useRef, useState } from "react";
import { ListChecks, X } from "lucide-react";
import { requestFailed, sendRequest } from "@/lib/client-request";

type Result =
  | { status: "ok"; keyPoints: string[]; actions: Array<{ task: string; owner: string }>; messageCount: number }
  | { status: "unavailable"; reason: string }
  | { status: "empty" | "failed" };

const UNAVAILABLE_KEYS: Record<string, string> = {
  not_configured: "aiUnavailableNotConfigured",
  monthly_budget: "aiUnavailableMonthlyBudget",
  user_daily_limit: "aiUnavailableUserDailyLimit",
  org_daily_limit: "aiUnavailableOrgDailyLimit",
};

/**
 * Key points and open actions of the conversation that is open. Nothing is
 * sent to the AI until the person asks for the summary, and only when they
 * have switched AI help on.
 */
export function ConversationSummary({ messageId, onClose }: { messageId: string; onClose: () => void }) {
  const t = useTranslations("webmail");
  // The answer and which request it belongs to; a different request means "still loading".
  const [answer, setAnswer] = useState<{ key: string; data: Result } | null>(null);
  const [turningOn, setTurningOn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const requestKey = `${messageId}:${attempt}`;
  const loading = answer?.key !== requestKey;
  const result = loading ? null : answer.data;

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ai/thread-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId }),
    })
      .then((r) => (r.ok ? r.json() : { status: "failed" }))
      .catch(() => ({ status: "failed" }))
      .then((data: Result) => {
        if (cancelled) return;
        setAnswer({ key: requestKey, data: data && typeof data.status === "string" ? data : { status: "failed" } });
      });
    return () => {
      cancelled = true;
    };
  }, [messageId, attempt, requestKey]);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  async function turnOn() {
    setTurningOn(true);
    try {
      const res = await sendRequest("/api/settings/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aiAssist: true }),
      });
      if (await requestFailed(res, t("couldNotTurnItOn"))) return;
      setAttempt((n) => n + 1);
    } finally {
      setTurningOn(false);
    }
  }

  const needsOptIn = result?.status === "unavailable" && result.reason === "not_opted_in";

  return (
    <section
      aria-label={t("conversationSummary")}
      aria-busy={loading}
      style={{ backgroundColor: "var(--env-row-hover)", borderColor: "var(--env-card-border)" }}
      className="zinq-surface-enter mb-4 rounded-xl border px-4 py-3 text-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 ref={headingRef} tabIndex={-1} className="flex items-center gap-2 text-[13px] font-semibold focus:outline-none">
          <ListChecks className="h-4 w-4 text-[var(--env-accent)]" aria-hidden="true" />{t("summaryOfThisConversation")}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("closeSummary")}
          className="rounded-md p-1 text-[var(--env-muted)] hover:bg-[var(--env-card-bg)] hover:text-current cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div aria-live="polite" className="mt-2">
        {loading && <p className="text-[13px] text-[var(--env-muted)]">{t("readingTheConversation")}</p>}

        {!loading && result?.status === "ok" && (
          <div className="space-y-3">
            <div>
              <h4 className="text-[12px] font-semibold text-[var(--env-muted)]">{t("keyPoints")}</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] leading-relaxed">
                {result.keyPoints.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-[12px] font-semibold text-[var(--env-muted)]">{t("stillToDo")}</h4>
              {result.actions.length === 0 ? (
                <p className="mt-1 text-[13px] text-[var(--env-muted)]">{t("nothingIsWaitingOnAnyone")}</p>
              ) : (
                <ul className="mt-1 space-y-1 text-[13px] leading-relaxed">
                  {result.actions.map((a, i) => (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--env-accent)]" />
                      <span>
                        {a.owner && <strong className="font-semibold">{a.owner}: </strong>}
                        {a.task}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-[12px] text-[var(--env-muted)]">{t("writtenByAiFrom")}{" "}{result.messageCount === 1 ? t("thisEmail") : t("messagecountEmails", { messageCount: result.messageCount })}. Check the
              emails before you rely on it.
            </p>
          </div>
        )}

        {!loading && needsOptIn && (
          <div className="space-y-2">
            <p className="text-[13px] text-[var(--env-muted)]">{t("summariesUseAiWhenYou")}</p>
            <button
              type="button"
              onClick={() => void turnOn()}
              disabled={turningOn}
              style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
              className="rounded-lg border px-3 py-1.5 text-[13px] font-medium hover:bg-[var(--env-row-hover)] disabled:opacity-60 cursor-pointer"
            >
              {turningOn ? t("turningOn2") : t("turnOnAiHelpAnd")}
            </button>
          </div>
        )}

        {!loading && result?.status === "unavailable" && !needsOptIn && (
          <p className="text-[13px] text-[var(--env-muted)]">
            {UNAVAILABLE_KEYS[result.reason] ? t(UNAVAILABLE_KEYS[result.reason]) : t("aiHelpIsNotAvailable")}
          </p>
        )}

        {!loading && result?.status === "empty" && (
          <p className="text-[13px] text-[var(--env-muted)]">{t("thereIsNoTextIn")}</p>
        )}

        {!loading && result?.status === "failed" && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[13px] text-[var(--env-muted)]">{t("theSummaryCouldnTBe")}</p>
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="text-[13px] font-medium underline cursor-pointer"
            >{t("tryAgain")}</button>
          </div>
        )}
      </div>
    </section>
  );
}
