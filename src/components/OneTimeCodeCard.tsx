"use client";

import { useTranslations } from "next-intl";
import React, { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { findOneTimeCode } from "@/lib/mail/one-time-code";

/** Shows a sign-in or verification code from the email big, with a Copy button. */
export function OneTimeCodeCard({
  subject,
  textBody,
  htmlBody,
}: {
  subject?: string;
  textBody?: string;
  htmlBody?: string;
}) {
  const t = useTranslations("webmail");
  const code = useMemo(
    () => findOneTimeCode({ subject, textBody, htmlBody }),
    [subject, textBody, htmlBody]
  );
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  if (!code) return null;
  const copied = copiedCode === code;

  return (
    <div
      className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3"
      style={{ backgroundColor: "var(--sl-muted, var(--env-row-hover))" }}
    >
      <div className="min-w-0">
        <div className="text-[12px] text-[var(--env-muted)]">{t("codeInThisEmail")}</div>
        <div
          className="mt-0.5 font-mono text-[22px] font-semibold tracking-[0.2em] tabular-nums text-[var(--env-text)] select-all"
          aria-label={t("codeJoin", { join: code.split("").join(" ") })}
        >
          {code}
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(
            () => setCopiedCode(code),
            () => setCopiedCode(null)
          );
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--env-accent)] hover:bg-[var(--env-accent-hover)] px-3.5 text-[13px] font-medium text-[var(--env-on-accent)] cursor-pointer transition-colors"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? t("copied") : t("copyCode")}
      </button>
    </div>
  );
}
