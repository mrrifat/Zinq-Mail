"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Globe, Plus, Loader2, CornerDownRight } from "lucide-react";
import { normalizeDomainInput } from "@/lib/mail/domain-setup";

const EXAMPLE_DOMAIN = "yourcompany.com";

interface Props {
  /** Adds the domain. Returns a plain error to show under the field, or null when it worked. */
  onAdd: (domain: string) => Promise<string | null>;
  autoFocus?: boolean;
}

/** One field that accepts a domain, a pasted web address or an email address. */
export function DomainAddForm({ onAdd, autoFocus }: Props) {
  const t = useTranslations("domains");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const parsed = normalizeDomainInput(value);
  const ready = Boolean(parsed.domain) && !parsed.error;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!ready) {
      setError(parsed.error || t("typeDomainExample"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const problem = await onAdd(parsed.domain);
      if (problem) setError(problem);
      else setValue("");
    } catch {
      setError(t("serverUnreachable"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Globe className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--env-muted)]" strokeWidth={1.75} />
          <input
            aria-label={t("domainNameAria")}
            aria-invalid={Boolean(error)}
            aria-describedby="domain-add-help"
            autoFocus={autoFocus}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="url"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError("");
            }}
            placeholder={EXAMPLE_DOMAIN}
            className={`w-full h-11 pl-10 pr-3 rounded-xl border bg-[var(--env-card-bg)] text-[14px] text-[var(--env-text)] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/20 focus:border-[var(--env-accent)] transition ${
              error ? "border-[var(--env-danger)]" : "border-[var(--env-card-border)]"
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 h-11 px-5 rounded-full sl-btn-primary text-[13px] font-medium transition cursor-pointer disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {busy ? t("adding") : t("addDomain")}
        </button>
      </div>
      <div id="domain-add-help" className="min-h-[18px] text-[12.5px]">
        {error ? (
          <p role="alert" className="text-[var(--env-danger)]">
            {error}
          </p>
        ) : ready ? (
          <p className="inline-flex items-center gap-1.5 text-[var(--env-muted)]">
            <CornerDownRight className="h-3.5 w-3.5" />
            <span>
              {parsed.changed
                ? t.rich("wellAddDomain", {
                    domain: parsed.domain,
                    dom: (c) => <span className="font-medium text-[var(--env-text)]">{c}</span>,
                  })
                : t.rich("addressesLookLike", {
                    domain: parsed.domain,
                    dom: (c) => <span className="font-medium text-[var(--env-text)]">{c}</span>,
                  })}
            </span>
          </p>
        ) : (
          <p className="text-[var(--env-muted)]">{t("domainAddHelp")}</p>
        )}
      </div>
    </form>
  );
}
